import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { SecretsVaultKeys } from '../utils/secrets';
import { BrevoEmailSender } from './brevo.email-sender';
import { EmailMessage } from './email.processor';

describe('BrevoEmailSender', () => {
  const message: EmailMessage = {
    from: { name: 'Universiteams', email: 'sender@example.com' },
    to: [{ name: 'Recipient', email: 'recipient@example.com' }],
    subject: 'Verify your email',
    text: 'Please verify your email.',
    html: '<p>Please verify your email.</p>',
  };
  const logger = new PinoLogger({});
  const sender = new BrevoEmailSender(
    new ConfigService({ [SecretsVaultKeys.SENDINBLUE_API_KEY]: 'example-key' }),
    logger,
  );
  let fetchMock: jest.SpiedFunction<typeof fetch>;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
    jest.spyOn(logger, 'debug').mockImplementation(() => {});
    jest.spyOn(logger, 'error').mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  it('posts the transactional email payload with API key authentication', async () => {
    const bcc = [{ name: 'Copy', email: 'copy@example.com' }];
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 201 }));

    await sender.sendMail({ ...message, bcc });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.brevo.com/v3/smtp/email',
      {
        method: 'POST',
        headers: {
          'api-key': 'example-key',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          sender: message.from,
          replyTo: message.from,
          to: message.to,
          bcc,
          subject: message.subject,
          htmlContent: message.html,
          textContent: message.text,
        }),
        redirect: 'error',
        signal: expect.any(AbortSignal),
      },
    );
  });

  it('omits absent BCC and accepts an empty success response', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(sender.sendMail(message)).resolves.toBeUndefined();

    const body = fetchMock.mock.calls[0][1]?.body;
    expect(body).toEqual(expect.any(String));
    expect(body).not.toContain('"bcc"');
  });

  it('rejects unsuccessful responses without logging the response body', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('provider error details', { status: 429 }),
    );

    await expect(sender.sendMail(message)).rejects.toThrow(
      /^Brevo sendMail failed with HTTP 429$/,
    );
    expect(logger.error).toHaveBeenCalledWith(
      new Error('Brevo sendMail failed with HTTP 429'),
      'Brevo failed to send email',
    );
  });

  it('propagates transport errors', async () => {
    const error = new TypeError('fetch failed');
    fetchMock.mockRejectedValueOnce(error);

    await expect(sender.sendMail(message)).rejects.toBe(error);
  });
});
