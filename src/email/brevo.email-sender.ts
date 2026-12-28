import { Injectable } from '@nestjs/common';
import { EmailMessage, IEmailSender } from './email.processor';
import { ConfigService } from '@nestjs/config';
import { SecretsVaultKeys } from '../utils/secrets';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class BrevoEmailSender implements IEmailSender {
  private readonly apiKey: string;

  constructor(
    config: ConfigService,
    private readonly logger: PinoLogger,
  ) {
    this.apiKey = config.getOrThrow<string>(
      SecretsVaultKeys.SENDINBLUE_API_KEY,
    );
  }

  async sendMail(emailMessage: EmailMessage): Promise<void> {
    const message = {
      sender: emailMessage.from,
      replyTo: emailMessage.from,
      to: emailMessage.to,
      bcc: emailMessage.bcc,
      subject: emailMessage.subject,
      htmlContent: emailMessage.html,
      textContent: emailMessage.text,
    };

    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': this.apiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify(message),
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      await response.body?.cancel();

      if (!response.ok) {
        throw new Error(`Brevo sendMail failed with HTTP ${response.status}`);
      }

      this.logger.debug(`Brevo sendMail response status: ${response.status}`);
    } catch (err) {
      this.logger.error(err as Error, 'Brevo failed to send email');
      throw err;
    }
  }
}
