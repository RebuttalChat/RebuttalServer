/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-return */
import { type rebuttal } from '../types.ts';
import { create_rebuttal } from '../server.ts';
import requestws from 'superwstest';
import iconv_lite from 'iconv-lite';
iconv_lite.encodingExists('foo');
import { event, priority } from '../events.ts';
import assert from 'assert';
import { v4 as uuidv4 } from 'uuid';
import { generate_totp_code } from '../totp.ts';

describe('protocol v0', () => {
    const admin_password = 'IHaveThisAmazingAdminPasswordForTesting';
    const device1 = {
        os: 'Linux',
        client: 'RebuttalTest',
        type: 'desktop',
    };
    const device2 = {
        os: "NotLinux",
        client: "RebuttalTest",
        type: "desktop"
    }
    let rebuttal: rebuttal | null = null;

    beforeAll(async () => {
        const config = {
            storage: 'json',
            port: 9000,
            servername: 'testing server',
            serverimg: 'img/server.png',
            gravatarfallback: 'monsterid',
            infinitesignup: 'user',
            plugins: [],
            test_mode: true,
        };
        rebuttal = await create_rebuttal(config);

        // Don't save storage to disk for tests.
        await rebuttal?.storage.generateSignUp(
            'user',
            '00000000-0000-0000-0000-000000000000',
        );
        await rebuttal?.storage.generateSignUp(
            'admin',
            '11111111-1111-1111-1111-111111111111',
        );
        await rebuttal?.storage.createAccount({
            id: '00000000-0000-1111-0000-000000000000',
            name: 'testadmin',
            email: 'test.admin@example.com',
            password_hash: "",
            group: 'admin',
        }, admin_password);
    });
    beforeEach((done) => {
        rebuttal?.listen(0, 'localhost', done);
    });

    afterEach((done) => {
        rebuttal?.close(done);
    });
    it('turns away clients using malformed JSON', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendText("{type:'message, error:'error;}")
            .expectClosed();
    });
    it("'login' passes", async () => {
        expect.assertions(0);
        assert(rebuttal !== null);

        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .expectJson(
                (reply) => reply.type === 'login' && reply.success == true,
            )
            .close()
            .expectClosed();
    });

    it("'login' fails with bad login", async () => {
        expect.assertions(0);
        assert(rebuttal !== null);

        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'someone@example.com',
                password: 'iforgor9999',
                protocol: 'v1',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .expectJson(
                (reply) =>
                    reply.type === 'error' &&
                    reply.message === 'Permission denied',
            )
            .close()
            .expectClosed();
    });

    it("attempting 'create room' from protocol v1 without switching", async () => {
        expect.assertions(0);
        assert(rebuttal !== null);

        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'createroom',
                roomType: 'text',
                roomName: 'Testers chat',
            })
            .expectJson((reply) => reply.type === 'error')
            .expectClosed();
    });

    it("'signup' works", async () => {
        expect.assertions(0);
        assert(rebuttal !== null);

        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'signup',
                password: 'icanhaspassword',
                email: 'someone@example.com',
                user_name: 'UserName',
                sign_up: '00000000-0000-0000-0000-000000000000',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'refresh_now')
            .close()
            .expectClosed();
    });

    it("'signup' fails with bad signup", async () => {
        expect.assertions(0);
        assert(rebuttal !== null);

        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'signup',
                password: 'icanhaspassword',
                email: 'someone@example.com',
                user_name: 'LetMeIn',
                sign_up: 'thisisnotavalidsignup',
                conn_uuid: uuidv4(),
                device: device1
            })
            .expectJson((reply) => reply.type === 'error')
            .close()
            .expectClosed();
    });

    it("'signup' followed by 'login' works", async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
        const this_conn_uuid = uuidv4();
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'signup',
                password: 'icanhasbetterpassword',
                email: 'admin@example.com',
                user_name: 'AdminUserName',
                sign_up: '11111111-1111-1111-1111-111111111111',
                conn_uuid: this_conn_uuid,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'refresh_now')
            .sendJson({
                type: 'login',
                password: 'icanhasbetterpassword',
                email: 'admin@example.com',
                protocol: 'v1',
                conn_uuid: this_conn_uuid,
                device: device1,
            })
            .expectJson(
                (reply) => reply.type === 'login' && reply.success == true,
            )
            .close()
            .expectClosed();
    });

    it('infinite signup', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
        const inf_conn_uuid = uuidv4();
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'signup',
                password: 'icanhasbetterpassword',
                email: 'infinite@example.com',
                user_name: 'AdminUserName',
                sign_up: 'sign_up',
                conn_uuid: inf_conn_uuid,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'refresh_now')
            .sendJson({
                type: 'login',
                password: 'icanhasbetterpassword',
                email: 'infinite@example.com',
                protocol: 'v1',
                conn_uuid: inf_conn_uuid,
                device: device1,
            })
            .expectJson(
                (reply) => reply.type === 'login' && reply.success == true,
            )
            .close()
            .expectClosed();
    });
    it('signup fails without enough information', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);

        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'signup',
                email: 'admin@example.com',
                user_name: 'AdminUserName',
                sign_up: 'sign_up',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'error')
            .close()
            .expectClosed();
    });
    it('login with unknown protocol fails', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);

        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'udp over https',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'error')
            .close()
            .expectClosed();
    });

    it('login with attempt to remain on protocol v0 fails', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);

        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v0',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'error')
            .close()
            .expectClosed();
    });
    it('disconnects older socket when logging in with same user, conn_uuid, and device', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
        const session_conn_uuid = uuidv4();
        const first_socket = requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: session_conn_uuid,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login' && reply.success == true);

        await first_socket;
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: session_conn_uuid,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login' && reply.success == true)
            .close()
            .expectClosed();
        await first_socket.expectClosed();
    });
    it('rejects unsolicited login_two_factor without prior challenge', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);

        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login_two_factor',
                code: '123456',
            })
            .expectJson((reply) => reply.type === 'error')
            .expectClosed();
    });
    it('rejects invalid 2FA code with error and disconnect', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
        const twofa_secret = 'JBSWY3DPEHPK3PXP';

        await rebuttal.storage.createAccount({
            id: uuidv4(),
            name: 'twofa_badcode_tester',
            email: 'twofa.badcode@example.com',
            password_hash: '',
            group: 'user',
            two_factor_secret: twofa_secret,
        }, 'TwoFactorTestPass123');

        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'twofa.badcode@example.com',
                password: 'TwoFactorTestPass123',
                protocol: 'v1',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .expectJson(
                (reply) =>
                    reply.type === 'login_challenge' &&
                    reply.reason === 'two_factor_required',
            )
            .sendJson({
                type: 'login_two_factor',
                code: '000000',
            })
            .expectJson((reply) => reply.type === 'error')
            .expectClosed();
    });
    it('challenges with retry_new_conn_uuid when another user reuses conn_uuid on same device', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
        const shared_conn_uuid = uuidv4();

        await rebuttal.storage.createAccount({
            id: uuidv4(),
            name: 'other_user',
            email: 'other.user@example.com',
            password_hash: '',
            group: 'user',
        }, 'OtherUserPass123');
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: shared_conn_uuid,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login' && reply.success == true)
            .close()
            .expectClosed();
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'other.user@example.com',
                password: 'OtherUserPass123',
                protocol: 'v1',
                conn_uuid: shared_conn_uuid,
                device: device1,
            })
            .expectJson(
                (reply) =>
                    reply.type === 'login_challenge' &&
                    reply.reason === 'retry_new_conn_uuid',
            )
            .close()
            .expectClosed();
    });
    it('enforces 2FA challenge and caches trusted device after login_two_factor', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
        const twofa_secret = 'JBSWY3DPEHPK3PXP';
        const trusted_conn_uuid = uuidv4();
        const untrusted_conn_uuid = uuidv4();
        await rebuttal.storage.createAccount({
            id: uuidv4(),
            name: 'twofa_tester',
            email: 'twofa@example.com',
            password_hash: '',
            group: 'user',
            two_factor_secret: twofa_secret,
        }, 'TwoFactorTestPass123');
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'twofa@example.com',
                password: 'TwoFactorTestPass123',
                protocol: 'v1',
                conn_uuid: trusted_conn_uuid,
                device: device1,
            })
            .expectJson(
                (reply) =>
                    reply.type === 'login_challenge' &&
                    reply.reason === 'two_factor_required',
            )
            .sendJson({
                type: 'login_two_factor',
                code: generate_totp_code(twofa_secret),
            })
            .expectJson((reply) => reply.type === 'login' && reply.success == true)
            .close()
            .expectClosed();
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'twofa@example.com',
                password: 'TwoFactorTestPass123',
                protocol: 'v1',
                conn_uuid: trusted_conn_uuid,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login' && reply.success == true)
            .close()
            .expectClosed();
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'twofa@example.com',
                password: 'TwoFactorTestPass123',
                protocol: 'v1',
                conn_uuid: untrusted_conn_uuid,
                device: device1,
            })
            .expectJson(
                (reply) =>
                    reply.type === 'login_challenge' &&
                    reply.reason === 'two_factor_required',
            )
            .close()
            .expectClosed();
    });
    it('rejects login when conn_uuid is bound to a different device', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
        const bound_conn_uuid = uuidv4();
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: bound_conn_uuid,
                device: device1,
            })
            .expectJson(
                (reply) => reply.type === 'login' && reply.success == true,
            )
            .close()
            .expectClosed();
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: bound_conn_uuid,
                device: device2,
            })
            .expectJson(
                (reply) =>
                    reply.type === 'login_challenge' &&
                    reply.reason === 'retry_new_conn_uuid',
            )
            .close()
            .expectClosed();
    });
    it('challenges with retry_new_conn_uuid on collision or device mismatch', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
        const shared_conn_uuid = uuidv4();
        const fresh_conn_uuid = uuidv4();
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: shared_conn_uuid,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login' && reply.success == true)
            .close()
            .expectClosed();
        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: shared_conn_uuid,
                device: { os: 'Windows', client: 'OtherClient', type: 'desktop' },
            })
            .expectJson(
                (reply) =>
                    reply.type === 'login_challenge' &&
                    reply.reason === 'retry_new_conn_uuid',
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: fresh_conn_uuid,
                device: { os: 'Windows', client: 'OtherClient', type: 'desktop' },
            })
            .expectJson((reply) => reply.type === 'login' && reply.success == true)
            .close()
            .expectClosed();
    });
    it('plugin may deny a valid signup', async () => {
        expect.assertions(0);
        event.listen('usercreate', priority.EARLY, (e) => {
            e.cancelled = true;
        });
        assert(rebuttal !== null);

        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'signup',
                password: 'icanhasbetterpassword',
                email: 'admin@example.com',
                user_name: 'AdminUserName',
                sign_up: 'sign_up',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'error')
            .close()
            .expectClosed();
    });

    it('plugin may deny valid login', async () => {
        expect.assertions(0);
        event.listen('userauth', priority.EARLY, (e) => {
            e.cancelled = true;
        });
        assert(rebuttal !== null);

        await requestws(rebuttal.server)
            .ws('/ipc', { rejectUnauthorized: false })
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'error')
            .close()
            .expectClosed();
    });
});
