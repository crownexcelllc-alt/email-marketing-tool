export interface AuthUser {
  id: string;
  email: string;
  fullName?: string;
  workspaceId?: string;
  roles: string[];
  isSuperAdmin: boolean;
  /** Feature permission keys; includes '*' (wildcard) when unrestricted. */
  permissions: string[];
  status: 'active' | 'disabled';
}

export interface AuthSession {
  token: string;
  user: AuthUser;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface SignupInput {
  fullName: string;
  email: string;
  password: string;
}

export interface SignupOtpResponse {
  status: 'PENDING_VERIFICATION' | 'EMAIL_ALREADY_EXISTS';
  email: string;
  message?: string;
}

export interface LoginOtpResponse {
  status: 'OTP_REQUIRED';
  email: string;
}

export type LoginResponse = LoginOtpResponse | AuthSession;

export interface VerifyOtpInput {
  email: string;
  code: string;
}
