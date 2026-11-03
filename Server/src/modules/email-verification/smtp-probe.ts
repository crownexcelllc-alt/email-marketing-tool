import { Socket } from 'node:net';

/**
 * Minimal, read-only SMTP conversation used to check whether a mailbox exists.
 *
 * We open a socket to the domain's MX, say EHLO + MAIL FROM, then issue RCPT TO
 * for each address we want to test and record the reply code. We never send
 * DATA, so no email is ever delivered — the remote server simply tells us
 * whether it would accept the recipient.
 *
 * Many networks block outbound port 25, and some providers always answer 250
 * (catch-all) or greylist unknown senders. The verifier accounts for all of
 * these; this helper only reports raw codes and never throws for a "normal"
 * rejection.
 */

export interface SmtpProbeOptions {
  host: string;
  port: number;
  heloName: string;
  fromAddress: string;
  /** Recipients to test, in order. The first is usually the catch-all canary. */
  recipients: string[];
  connectTimeoutMs: number;
  commandTimeoutMs: number;
}

export interface SmtpRecipientResult {
  recipient: string;
  /** SMTP reply code (e.g. 250, 550). 0 means no answer was received. */
  code: number;
  /** The textual portion of the reply, for diagnostics. */
  text: string;
}

export interface SmtpProbeResult {
  /** The probe connected and completed the handshake. */
  connected: boolean;
  /** Set when we never got far enough to test recipients. */
  error?: string;
  results: SmtpRecipientResult[];
}

interface PendingReply {
  resolve: (reply: { code: number; text: string }) => void;
  reject: (err: Error) => void;
}

/** Parses a (possibly multi-line) SMTP reply buffer into code + text. */
function parseReply(buffer: string): { code: number; text: string } | null {
  const lines = buffer.split(/\r?\n/).filter((line) => line.length > 0);
  if (lines.length === 0) {
    return null;
  }
  // A reply is complete when the last buffered line is "NNN <text>" (space,
  // not hyphen, after the code). Continuation lines use "NNN-<text>".
  const last = lines[lines.length - 1];
  const match = /^(\d{3})(.)(.*)$/.exec(last);
  if (!match || match[2] === '-') {
    return null;
  }
  const code = Number(match[1]);
  const text = lines.map((line) => line.slice(4)).join(' ');
  return { code, text };
}

export function smtpProbe(options: SmtpProbeOptions): Promise<SmtpProbeResult> {
  return new Promise((resolve) => {
    const socket = new Socket();
    const results: SmtpRecipientResult[] = [];
    let buffer = '';
    let pending: PendingReply | null = null;
    let settled = false;
    let commandTimer: NodeJS.Timeout | null = null;

    const clearCommandTimer = (): void => {
      if (commandTimer) {
        clearTimeout(commandTimer);
        commandTimer = null;
      }
    };

    const finish = (result: SmtpProbeResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearCommandTimer();
      try {
        socket.destroy();
      } catch {
        // socket already gone — nothing to do
      }
      resolve(result);
    };

    const fail = (error: string): void => {
      finish({ connected: results.length > 0 || buffer.length > 0, error, results });
    };

    /** Waits for the next complete SMTP reply. */
    const readReply = (): Promise<{ code: number; text: string }> =>
      new Promise((res, rej) => {
        pending = { resolve: res, reject: rej };
        commandTimer = setTimeout(() => {
          pending = null;
          rej(new Error('command_timeout'));
        }, options.commandTimeoutMs);
      });

    const send = (line: string): void => {
      socket.write(`${line}\r\n`);
    };

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (!pending) {
        return;
      }
      const reply = parseReply(buffer);
      if (reply) {
        buffer = '';
        clearCommandTimer();
        const resolver = pending;
        pending = null;
        resolver.resolve(reply);
      }
    });

    socket.on('error', (err) => {
      const resolver = pending;
      pending = null;
      clearCommandTimer();
      if (resolver) {
        resolver.reject(err);
      } else {
        fail(err.message);
      }
    });

    socket.on('close', () => {
      if (!settled && pending) {
        const resolver = pending;
        pending = null;
        resolver.reject(new Error('connection_closed'));
      }
    });

    const run = async (): Promise<void> => {
      try {
        // Greeting (220).
        const greeting = await readReply();
        if (greeting.code >= 500) {
          fail(`greeting_${greeting.code}`);
          return;
        }

        send(`EHLO ${options.heloName}`);
        const ehlo = await readReply();
        if (ehlo.code >= 500) {
          // Fall back to the older HELO verb.
          send(`HELO ${options.heloName}`);
          const helo = await readReply();
          if (helo.code >= 500) {
            fail(`helo_${helo.code}`);
            return;
          }
        }

        send(`MAIL FROM:<${options.fromAddress}>`);
        const mailFrom = await readReply();
        if (mailFrom.code >= 500) {
          fail(`mail_from_${mailFrom.code}`);
          return;
        }

        for (const recipient of options.recipients) {
          send(`RCPT TO:<${recipient}>`);
          const rcpt = await readReply();
          results.push({ recipient, code: rcpt.code, text: rcpt.text });
        }

        send('QUIT');
        finish({ connected: true, results });
      } catch (err) {
        fail(err instanceof Error ? err.message : 'probe_failed');
      }
    };

    socket.setTimeout(options.connectTimeoutMs, () => {
      fail('connect_timeout');
    });

    socket.connect(options.port, options.host, () => {
      socket.setTimeout(0);
      void run();
    });
  });
}
