export function validEnv(
  overrides: Record<string, string | undefined> = {},
): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '4000',
    CLIENT_ORIGIN: 'http://localhost:5173',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/ugaaswave_test',
    STORAGE_DIR: '../storage',
    QUEUE_CONCURRENCY: '1',
    STARTER_EMAIL: 'owner@example.com',
    STARTER_PASSWORD: '',
    AUTH_PEPPER: 'test-pepper-0123456789abcdef0123456789abcdef',
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '465',
    SMTP_SECURE: 'true',
    SMTP_USER: 'owner@example.com',
    SMTP_PASS: '',
    MAIL_FROM: 'owner@example.com',
    MAIL_TRANSPORT: 'json',
    LOG_LEVEL: 'silent',
    ...overrides,
  };
}
