import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { compare, hash } from 'bcryptjs';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ConfigService } from '@nestjs/config';
import { isEmail } from 'class-validator';
import { createTransport } from 'nodemailer';
import { AppException } from '../../common/exceptions/app.exception';
import { ALL_PERMISSIONS_WILDCARD } from '../../common/constants/permission.enum';
import { AuthUser } from '../../common/types/auth-user.type';
import { UserAccountStatus } from '../users/schemas/user.schema';
import { UsersService } from '../users/users.service';
import { WorkspaceRole } from '../workspaces/constants/workspace-role.enum';
import { WorkspacesService } from '../workspaces/workspaces.service';
import { LoginDto } from './dto/login.dto';
import { SignupDto } from './dto/signup.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { ResendOtpDto } from './dto/resend-otp.dto';
import { JwtPayload } from './interfaces/jwt-payload.interface';
import { AuthResponse, PublicUserProfile } from './types/auth-response.type';
import { OtpPurpose, OtpVerification } from './schemas/otp-verification.schema';
import { buildOtpEmail } from './templates/otp-email.template';

const PASSWORD_SALT_ROUNDS = 12;

function isLocalhostOrigin(origin?: string): boolean {
  if (!origin) return false;

  try {
    const hostname = new URL(origin).hostname.toLowerCase();
    return (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '[::1]' ||
      hostname === '::1'
    );
  } catch {
    return false;
  }
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    private readonly workspacesService: WorkspacesService,
    private readonly configService: ConfigService,
    @InjectModel(OtpVerification.name)
    private readonly otpVerificationModel: Model<OtpVerification>,
  ) {}

  async signup(dto: SignupDto): Promise<{ status: string; email: string; message?: string }> {
    const email = dto.email.trim().toLowerCase();

    const existingUser = await this.usersService.findByEmail(email);
    if (existingUser) {
      return {
        status: 'EMAIL_ALREADY_EXISTS',
        email,
        message: 'An account with this email already exists',
      };
    }

    const passwordHash = await hash(dto.password, PASSWORD_SALT_ROUNDS);
    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 mins expiry

    await this.otpVerificationModel.findOneAndUpdate(
      { email },
      {
        purpose: OtpPurpose.SIGNUP,
        fullName: dto.fullName.trim(),
        passwordHash,
        otpCode,
        expiresAt,
        workspaceName: dto.workspaceName?.trim(),
      },
      { upsert: true, returnDocument: 'after' },
    );

    await this.sendOtpEmail(email, otpCode, OtpPurpose.SIGNUP);

    return {
      status: 'PENDING_VERIFICATION',
      email,
    };
  }

  async login(
    dto: LoginDto,
    origin?: string,
  ): Promise<AuthResponse | { status: 'OTP_REQUIRED'; email: string }> {
    const email = dto.email.trim().toLowerCase();
    const localTestLogin = this.configService.get<{
      enabled: boolean;
      username: string;
      password: string;
    }>('app.localTestLogin', { infer: true });

    if (
      this.configService.get<string>('app.nodeEnv', { infer: true }) === 'development' &&
      localTestLogin?.enabled &&
      isLocalhostOrigin(origin) &&
      email === localTestLogin.username.toLowerCase() &&
      dto.password === localTestLogin.password
    ) {
      const localUser = await this.usersService.findByEmailLocalPart(email);
      if (!localUser) {
        throw new AppException(
          HttpStatus.UNAUTHORIZED,
          'INVALID_CREDENTIALS',
          'Invalid email or password',
        );
      }
      if (localUser.status === UserAccountStatus.DISABLED) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          'ACCOUNT_DISABLED',
          'Your account has been disabled. Contact your administrator.',
        );
      }

      return this.buildAuthResponse(localUser);
    }

    if (!isEmail(email)) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'INVALID_CREDENTIALS',
        'Invalid email or password',
      );
    }

    const user = await this.usersService.findByEmailWithPassword(email);

    if (!user?.passwordHash) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'INVALID_CREDENTIALS',
        'Invalid email or password',
      );
    }

    const isPasswordValid = await compare(dto.password, user.passwordHash);
    if (!isPasswordValid) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'INVALID_CREDENTIALS',
        'Invalid email or password',
      );
    }

    if (user.status === UserAccountStatus.DISABLED) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'ACCOUNT_DISABLED',
        'Your account has been disabled. Contact your administrator.',
      );
    }

    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 mins expiry

    await this.otpVerificationModel.findOneAndUpdate(
      { email },
      {
        $set: { purpose: OtpPurpose.LOGIN, otpCode, expiresAt },
        $unset: { fullName: '', passwordHash: '', workspaceName: '' },
      },
      { upsert: true, returnDocument: 'after' },
    );

    await this.sendOtpEmail(email, otpCode, OtpPurpose.LOGIN);

    return {
      status: 'OTP_REQUIRED',
      email,
    };
  }

  async verifyLoginOtp(dto: VerifyOtpDto): Promise<AuthResponse> {
    const email = dto.email.trim().toLowerCase();
    const verification = await this.otpVerificationModel.findOne({ email }).exec();

    if (!verification || verification.purpose !== OtpPurpose.LOGIN) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'VERIFICATION_NOT_FOUND',
        'No verification request found for this email. Please sign in again.',
      );
    }

    if (verification.expiresAt < new Date()) {
      await this.otpVerificationModel.deleteOne({ email }).exec();
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VERIFICATION_EXPIRED',
        'Verification code has expired. Please sign in again.',
      );
    }

    if (verification.otpCode !== dto.code) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'INVALID_OTP',
        'Invalid verification code. Please check and try again.',
      );
    }

    const user = await this.usersService.findByEmailWithPassword(email);
    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Unauthorized');
    }

    if (user.status === UserAccountStatus.DISABLED) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'ACCOUNT_DISABLED',
        'Your account has been disabled. Contact your administrator.',
      );
    }

    await this.otpVerificationModel.deleteOne({ email }).exec();

    return this.buildAuthResponse(user);
  }

  async me(authUser: AuthUser): Promise<{ user: PublicUserProfile }> {
    const user = await this.usersService.findById(authUser.sub);
    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Unauthorized');
    }

    return {
      user: {
        ...this.toPublicUser(user),
        workspaceId: authUser.workspaceId,
      },
    };
  }

  async startSuperAdminWorkspaceSession(
    authUser: AuthUser,
    workspaceId: string,
  ): Promise<AuthResponse> {
    const user = await this.usersService.findById(authUser.sub);
    if (!user?.isSuperAdmin) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'SUPER_ADMIN_REQUIRED',
        'Only a Super Admin can open a business session.',
      );
    }
    if (user.status === UserAccountStatus.DISABLED) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'ACCOUNT_DISABLED',
        'Your account has been disabled. Contact your administrator.',
      );
    }

    const workspace = await this.workspacesService.findById(workspaceId);
    if (!workspace) {
      throw new AppException(HttpStatus.NOT_FOUND, 'BUSINESS_NOT_FOUND', 'Business not found');
    }

    const token = this.jwtService.sign({
      sub: user.id,
      email: user.email,
      workspaceId: workspace.id,
      actingAsWorkspaceId: workspace.id,
      roles: [],
    } satisfies JwtPayload);

    return {
      accessToken: token,
      tokenType: 'Bearer',
      user: {
        ...this.toPublicUser(user),
        workspaceId: workspace.id,
      },
    };
  }

  async startSuperAdminUserSession(
    authUser: AuthUser,
    workspaceId: string,
    targetUserId: string,
  ): Promise<AuthResponse> {
    const actor = await this.usersService.findById(authUser.sub);
    if (!actor?.isSuperAdmin) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'SUPER_ADMIN_REQUIRED',
        'Only a Super Admin can open a user session.',
      );
    }
    if (actor.status === UserAccountStatus.DISABLED) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'ACCOUNT_DISABLED',
        'Your account has been disabled. Contact your administrator.',
      );
    }

    const [workspace, targetUser] = await Promise.all([
      this.workspacesService.findById(workspaceId),
      this.usersService.findById(targetUserId),
    ]);
    if (!workspace) {
      throw new AppException(HttpStatus.NOT_FOUND, 'BUSINESS_NOT_FOUND', 'Business not found');
    }
    if (!targetUser) {
      throw new AppException(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', 'User not found');
    }
    if (targetUser.status === UserAccountStatus.DISABLED) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'ACCOUNT_DISABLED',
        'This user account is disabled and cannot be opened.',
      );
    }

    const workspaceMember = workspace.members.find(
      (member) => member.userId.toString() === targetUser.id,
    );
    const userMembership = targetUser.workspaces.find(
      (membership) => membership.workspaceId.toString() === workspace.id,
    );
    if (!workspaceMember || !userMembership) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'USER_NOT_IN_BUSINESS',
        'This user is not a member of the selected business.',
      );
    }
    if (workspaceMember.role !== userMembership.role) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'WORKSPACE_MEMBERSHIP_INCONSISTENT',
        'The user role is inconsistent across business membership records.',
      );
    }

    const token = this.jwtService.sign({
      sub: targetUser.id,
      email: targetUser.email,
      workspaceId: workspace.id,
      roles: [userMembership.role],
    } satisfies JwtPayload);

    return {
      accessToken: token,
      tokenType: 'Bearer',
      user: {
        ...this.toPublicUser(targetUser),
        workspaceId: workspace.id,
      },
    };
  }

  private buildAuthResponse(user: {
    id: string;
    email: string;
    defaultWorkspaceId?: { toString: () => string } | null;
    workspaces?: Array<{ workspaceId: { toString: () => string }; role: WorkspaceRole }>;
    fullName: string;
    isSuperAdmin?: boolean;
    permissions?: string[];
    status?: UserAccountStatus;
    createdAt?: Date;
    updatedAt?: Date;
  }): AuthResponse {
    const workspaceId = this.resolveEffectiveWorkspaceId(user);

    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      workspaceId,
      roles: this.resolveWorkspaceRoles(user, workspaceId),
    };

    return {
      accessToken: this.jwtService.sign(payload),
      tokenType: 'Bearer',
      user: this.toPublicUser(user),
    };
  }

  private resolveWorkspaceRoles(
    user: {
      workspaces?: Array<{ workspaceId: { toString: () => string }; role: WorkspaceRole }>;
    },
    workspaceId?: string,
  ): WorkspaceRole[] {
    if (!workspaceId || !user.workspaces?.length) {
      return [];
    }

    const membership = user.workspaces.find(
      (workspaceRole) => workspaceRole.workspaceId.toString() === workspaceId,
    );

    return membership ? [membership.role] : [];
  }

  private resolveEffectiveWorkspaceId(user: {
    defaultWorkspaceId?: { toString: () => string } | null;
    workspaces?: Array<{ workspaceId: { toString: () => string }; role: WorkspaceRole }>;
  }): string | undefined {
    if (user.defaultWorkspaceId) {
      return user.defaultWorkspaceId.toString();
    }

    return user.workspaces?.[0]?.workspaceId?.toString();
  }

  private toPublicUser(user: {
    id: string;
    fullName: string;
    email: string;
    defaultWorkspaceId?: { toString: () => string } | null;
    workspaces?: Array<{ workspaceId: { toString: () => string }; role: WorkspaceRole }>;
    isSuperAdmin?: boolean;
    permissions?: string[];
    status?: UserAccountStatus;
    createdAt?: Date;
    updatedAt?: Date;
  }): PublicUserProfile {
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      defaultWorkspaceId: user.defaultWorkspaceId?.toString() ?? null,
      workspaces: (user.workspaces ?? []).map((workspaceRole) => ({
        workspaceId: workspaceRole.workspaceId.toString(),
        role: workspaceRole.role,
      })),
      isSuperAdmin: user.isSuperAdmin ?? false,
      permissions: user.permissions ?? [ALL_PERMISSIONS_WILDCARD],
      status: user.status ?? UserAccountStatus.ACTIVE,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  async verifyOtp(dto: VerifyOtpDto): Promise<AuthResponse> {
    const email = dto.email.trim().toLowerCase();
    const verification = await this.otpVerificationModel.findOne({ email }).exec();

    if (!verification || verification.purpose !== OtpPurpose.SIGNUP) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'VERIFICATION_NOT_FOUND',
        'No verification request found for this email. Please sign up again.',
      );
    }

    if (verification.expiresAt < new Date()) {
      await this.otpVerificationModel.deleteOne({ email }).exec();
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VERIFICATION_EXPIRED',
        'Verification code has expired. Please sign up again.',
      );
    }

    if (verification.otpCode !== dto.code) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'INVALID_OTP',
        'Invalid verification code. Please check and try again.',
      );
    }

    // Check once more to ensure user didn't register concurrently
    const existingUser = await this.usersService.findByEmail(email);
    if (existingUser) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'EMAIL_ALREADY_EXISTS',
        'An account with this email already exists',
      );
    }

    if (!verification.fullName || !verification.passwordHash) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VERIFICATION_NOT_FOUND',
        'No verification request found for this email. Please sign up again.',
      );
    }

    let createdUser = await this.usersService.createUser({
      fullName: verification.fullName,
      email,
      passwordHash: verification.passwordHash,
    });

    try {
      const workspace = await this.workspacesService.createDefaultWorkspaceForUser({
        ownerUserId: createdUser.id,
        ownerFullName: createdUser.fullName,
        name: verification.workspaceName,
      });

      const syncedUser = await this.usersService.assignDefaultWorkspace(
        createdUser.id,
        workspace.id,
        WorkspaceRole.OWNER,
      );

      if (!syncedUser) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          'USER_NOT_FOUND',
          'User not found after signup',
        );
      }

      createdUser = syncedUser;

      // Delete the verification record upon successful user creation
      await this.otpVerificationModel.deleteOne({ email }).exec();

      return this.buildAuthResponse(createdUser);
    } catch (error: unknown) {
      await this.usersService.deleteById(createdUser.id);
      if (error instanceof AppException) {
        throw error;
      }

      throw new AppException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'SIGNUP_WORKSPACE_SETUP_FAILED',
        'Unable to complete signup workspace setup',
      );
    }
  }

  async resendOtp(dto: ResendOtpDto): Promise<{ status: string; email: string }> {
    const email = dto.email.trim().toLowerCase();
    const verification = await this.otpVerificationModel.findOne({ email }).exec();

    if (!verification) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'VERIFICATION_NOT_FOUND',
        'No verification request found for this email. Please sign up again.',
      );
    }

    // Enforce 1-minute resend limit in backend
    const timeElapsed = Date.now() - new Date(verification.updatedAt).getTime();
    if (timeElapsed < 60000) {
      const secondsLeft = Math.ceil((60000 - timeElapsed) / 1000);
      throw new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        'RESEND_COOLDOWN',
        `Please wait ${secondsLeft} seconds before requesting a new code.`,
      );
    }

    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 mins expiry

    verification.otpCode = otpCode;
    verification.expiresAt = expiresAt;
    await verification.save();

    await this.sendOtpEmail(email, otpCode, verification.purpose);

    return {
      status: verification.purpose === OtpPurpose.LOGIN ? 'OTP_REQUIRED' : 'PENDING_VERIFICATION',
      email,
    };
  }

  private async sendOtpEmail(
    email: string,
    otpCode: string,
    purpose: OtpPurpose = OtpPurpose.SIGNUP,
  ): Promise<void> {
    const host = this.configService.get<string>('systemEmail.host');
    const port = this.configService.get<number>('systemEmail.port');
    const user = this.configService.get<string>('systemEmail.user');
    const pass = this.configService.get<string>('systemEmail.pass');
    const from = this.configService.get<string>('systemEmail.from');

    this.logger.log(`[OTP Verification] Generated code ${otpCode} for email ${email}`);

    if (!host || !user || !pass) {
      this.logger.warn(
        `System SMTP not configured. OTP code ${otpCode} printed to console above instead of being emailed.`,
      );
      return;
    }

    // SYSTEM_SMTP_FROM may be `Brand <addr>`, a bare address, or just a display name.
    const configuredFrom = from?.trim() ?? '';
    const displayName = configuredFrom
      .replace(/<[^>]*>/, '')
      .replace(/"/g, '')
      .trim();
    const brand = displayName && !displayName.includes('@') ? displayName : 'Email Marketing Tool';
    const fromHeader = configuredFrom.includes('<') ? configuredFrom : `"${brand}" <${user}>`;
    const message = buildOtpEmail({
      brand,
      code: otpCode,
      purpose,
      recipient: email,
      expiresInMinutes: 15,
    });

    try {
      const transporter = createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
      });

      await transporter.sendMail({
        from: fromHeader,
        to: email,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      this.logger.log(`Verification email sent successfully to ${email}`);
    } catch (error) {
      this.logger.error(`Failed to send verification email to ${email}`, error);
      this.logger.warn(`Fallback: OTP code for ${email} is ${otpCode}`);
    }
  }
}
