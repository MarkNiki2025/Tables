import { describe, expect, it } from 'vitest';
import { startTestApp } from '../../../../test/app.js';
import { sha256 } from '../../../../test/auth.js';
import { newAccount, readSignedIn, send, type RequestOptions } from '../../../../test/http.js';
import { createLogRecorder } from '../../../../test/log-recorder.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';

describe('logs', () => {
  it('contain no passwords, tokens or hashes', async () => {
    const logs = createLogRecorder();
    const logged = await startTestApp({ logger: logs.logger });
    const call = (method: string, path: string, options?: RequestOptions) =>
      send(`${logged.url}/auth/${path}`, method, options);
    try {
      const account = newAccount();
      const signedIn = await readSignedIn(await call('POST', 'register', { body: account }));
      await call('POST', 'register', { body: account });
      await call('POST', 'login', { body: { email: account.email, password: 'wrong-password' } });
      await call('POST', 'refresh', { refreshToken: signedIn.refreshToken });
      await call('POST', 'refresh', { refreshToken: signedIn.refreshToken });
      await call('GET', 'me', { accessToken: `${signedIn.accessToken}x` });
      const { passwordHash } = await logged.app
        .get(PrismaService)
        .user.findUniqueOrThrow({ where: { id: signedIn.user.id } });

      expect(logs.text()).not.toBe('');
      for (const secret of [
        account.password,
        'wrong-password',
        signedIn.accessToken,
        signedIn.refreshToken,
        sha256(signedIn.refreshToken),
        passwordHash,
      ]) {
        expect(logs.text()).not.toContain(secret);
      }
    } finally {
      await logged.app.close();
    }
  });
});
