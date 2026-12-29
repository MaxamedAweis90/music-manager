import request from 'supertest';
import { provisionStarterUser } from '../../src/services/auth/provisioning.js';
import type { TestContext } from './testContext.js';

export interface AuthenticateTestAgentOptions {
  email?: string;
  password?: string;
  saveDevice?: boolean;
  provision?: boolean;
}

/**
 * Logs a persisted Supertest agent in as the starter account (including the
 * OTP step when required) and returns the agent with session cookies attached.
 */
export async function authenticateTestAgent(
  ctx: TestContext,
  options: AuthenticateTestAgentOptions = {},
) {
  if (options.provision ?? true) {
    await provisionStarterUser(ctx.config);
  }

  const email = options.email ?? ctx.config.starterEmail;
  const password = options.password ?? ctx.config.starterPassword;
  const saveDevice = options.saveDevice ?? false;
  const agent = request.agent(ctx.app);

  const otpCountBefore = ctx.mailer.otp.length;
  const loginRes = await agent.post('/api/v1/auth/login').send({ email, password });
  if (loginRes.status !== 200) {
    throw new Error(`Test login failed with status ${loginRes.status}`);
  }

  let verifyRes = loginRes;
  if (loginRes.body.status === 'verification_required') {
    const otp = ctx.mailer.otp.slice(otpCountBefore).at(-1);
    if (!otp) throw new Error('Expected an OTP email for the test login');
    verifyRes = await agent.post('/api/v1/auth/verify').send({
      challengeId: loginRes.body.challengeId,
      code: otp.code,
      saveDevice,
    });
    if (verifyRes.status !== 200) {
      throw new Error(`Test OTP verification failed with status ${verifyRes.status}`);
    }
  }

  return { agent, loginRes, verifyRes };
}
