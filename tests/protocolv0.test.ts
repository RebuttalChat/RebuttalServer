import iconv_lite from 'iconv-lite';
iconv_lite.encodingExists('foo');
import { event, priority } from '../events.ts';
import { v4 as uuidv4 } from 'uuid';
import { generate_totp_code } from '../totp.ts';
import type { v0_shared_device } from '../protocol/iface/v0/shared.iface.ts';
import {
    connect_test_ws,
    create_test_fixture,
    type test_fixture,
} from './typed_server.ts';
import type { any_cts_packet } from '../protocol/iface/all.iface.ts';

describe('protocol v0', () => {
    const device1 = {
        os: 'Linux',
        client: 'RebuttalTest',
        type: 'desktop',
    } satisfies v0_shared_device;
    let fx!: test_fixture;
    let rebuttal!: test_fixture['rebuttal'];
    let admin_password = '';

    beforeEach(async () => {
        fx = await create_test_fixture();
        rebuttal = fx.rebuttal;
        admin_password = fx.admin_password;
    });

    afterEach(async () => {
        await fx.teardown();
    });

    it('turns away clients using malformed JSON', async () => {
        expect.assertions(0);

        await connect_test_ws(rebuttal.server)
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendText("{type:'message, error:'error;}")
            .expectClosed();
    });
    it("'login' passes", async () => {
        expect.assertions(0);
        const this_conn_id = uuidv4();

        await connect_test_ws(rebuttal.server)
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: this_conn_id,
                device: device1,
            })
            .expectJson(
                (reply) =>
                    reply.type === 'login' &&
                    reply.success === true &&
                    reply.user_id === fx.admin_user.id &&
                    reply.conn_id === this_conn_id &&
                    typeof reply.peer_id === 'string' &&
                    reply.peer_id.length > 0,
            )
            .close()
            .expectClosed();
    });

    it("'login' fails with bad login", async () => {
        expect.assertions(0);

        await connect_test_ws(rebuttal.server)
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'someone@example.com',
                password: 'iforgor9999',
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .expectJson(
                (reply) =>
                    reply.type === 'error' &&
                    reply.message === 'Permission denied',
            )
            .expectClosed();
    });

    it("attempting 'create room' from protocol v1 without switching", async () => {
        expect.assertions(0);

        await connect_test_ws(rebuttal.server)

            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'create_room',
                room_type: 'text',
                room_name: 'Testers chat',
                position: 100,
            })
            .expectJson((reply) => reply.type === 'error')
            .expectClosed();
    });

    it("'signup' works", async () => {
        expect.assertions(0);

        await connect_test_ws(rebuttal.server)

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
                conn_id: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'refresh_now')
            .close()
            .expectClosed();
    });

    it("'signup' fails with bad signup", async () => {
        expect.assertions(0);

        await connect_test_ws(rebuttal.server)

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
                conn_id: uuidv4(),
                device: device1
            })
            .expectJson((reply) => reply.type === 'error')
            .expectClosed();
    });

    it("'signup' followed by 'login' works", async () => {
        expect.assertions(0);
        const this_conn_id = uuidv4();
        await connect_test_ws(rebuttal.server)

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
                conn_id: this_conn_id,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'refresh_now')
            .sendJson({
                type: 'login',
                password: 'icanhasbetterpassword',
                email: 'admin@example.com',
                protocol: 'v1',
                conn_id: this_conn_id,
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
        const inf_conn_id = uuidv4();
        await connect_test_ws(rebuttal.server)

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
                conn_id: inf_conn_id,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'refresh_now')
            .sendJson({
                type: 'login',
                password: 'icanhasbetterpassword',
                email: 'infinite@example.com',
                protocol: 'v1',
                conn_id: inf_conn_id,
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

        await connect_test_ws(rebuttal.server)

            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
            .sendJson({
                type: 'signup',
                email: 'admin@example.com',
                user_name: 'AdminUserName',
                sign_up: 'sign_up',
                conn_id: uuidv4(),
                device: device1,
            } as unknown as any_cts_packet)
            .expectJson((reply) => reply.type === 'error')
            .expectClosed();
    });
    it('login with unknown protocol fails', async () => {
        expect.assertions(0);

        await connect_test_ws(rebuttal.server)

            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'udp over https',
                conn_id: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'error')
            .expectClosed();
    });

    it('login with attempt to remain on protocol v0 fails', async () => {
        expect.assertions(0);

        await connect_test_ws(rebuttal.server)

            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v0',
                conn_id: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'error')
            .expectClosed();
    });
    it('disconnects older socket when logging in with same user, conn_id, and device', async () => {
        expect.assertions(0);
        const session_conn_id = uuidv4();
        const first_socket = connect_test_ws(rebuttal.server)

            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: session_conn_id,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login' && reply.success == true);

        await first_socket;
        await connect_test_ws(rebuttal.server)

            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: session_conn_id,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login' && reply.success == true)
            .close()
            .expectClosed();
        await first_socket.expectClosed();
    });
    it('rejects unsolicited login_two_factor without prior challenge', async () => {
        expect.assertions(0);

        await connect_test_ws(rebuttal.server)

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
        const twofa_secret = 'JBSWY3DPEHPK3PXP';

        await rebuttal.storage.createAccount({
            id: uuidv4(),
            name: 'twofa_badcode_tester',
            email: 'twofa.badcode@example.com',
            password_hash: '',
            group: 'user',
            two_factor_secret: twofa_secret,
        }, 'TwoFactorTestPass123');

        await connect_test_ws(rebuttal.server)

            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'twofa.badcode@example.com',
                password: 'TwoFactorTestPass123',
                protocol: 'v1',
                conn_id: uuidv4(),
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
    it('challenges with retry_new_conn_id when another user reuses conn_id on same device', async () => {
        expect.assertions(0);
        const shared_conn_id = uuidv4();

        await rebuttal.storage.createAccount({
            id: uuidv4(),
            name: 'other_user',
            email: 'other.user@example.com',
            password_hash: '',
            group: 'user',
        }, 'OtherUserPass123');
        await connect_test_ws(rebuttal.server)

            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: shared_conn_id,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login' && reply.success == true)
            .close()
            .expectClosed();
        await connect_test_ws(rebuttal.server)

            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'other.user@example.com',
                password: 'OtherUserPass123',
                protocol: 'v1',
                conn_id: shared_conn_id,
                device: device1,
            })
            .expectJson(
                (reply) =>
                    reply.type === 'login_challenge' &&
                    reply.reason === 'retry_new_conn_id',
            )
            .close()
            .expectClosed();
    });
    it('enforces 2FA challenge and caches trusted device after login_two_factor', async () => {
        expect.assertions(0);
        const twofa_secret = 'JBSWY3DPEHPK3PXP';
        const trusted_conn_id = uuidv4();
        const untrusted_conn_id = uuidv4();
        await rebuttal.storage.createAccount({
            id: uuidv4(),
            name: 'twofa_tester',
            email: 'twofa@example.com',
            password_hash: '',
            group: 'user',
            two_factor_secret: twofa_secret,
        }, 'TwoFactorTestPass123');
        await connect_test_ws(rebuttal.server)

            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'twofa@example.com',
                password: 'TwoFactorTestPass123',
                protocol: 'v1',
                conn_id: trusted_conn_id,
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
        await connect_test_ws(rebuttal.server)

            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'twofa@example.com',
                password: 'TwoFactorTestPass123',
                protocol: 'v1',
                conn_id: trusted_conn_id,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login' && reply.success == true)
            .close()
            .expectClosed();
        await connect_test_ws(rebuttal.server)

            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'twofa@example.com',
                password: 'TwoFactorTestPass123',
                protocol: 'v1',
                conn_id: untrusted_conn_id,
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
    it('challenges with retry_new_conn_id on collision or device mismatch', async () => {
        expect.assertions(0);
        const shared_conn_id = uuidv4();
        const fresh_conn_id = uuidv4();
        await connect_test_ws(rebuttal.server)

            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: shared_conn_id,
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login' && reply.success == true)
            .close()
            .expectClosed();
        await connect_test_ws(rebuttal.server)

            .expectJson((reply) => reply.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: shared_conn_id,
                device: { os: 'Windows', client: 'OtherClient', type: 'desktop' },
            })
            .expectJson(
                (reply) =>
                    reply.type === 'login_challenge' &&
                    reply.reason === 'retry_new_conn_id',
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: fresh_conn_id,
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

        await connect_test_ws(rebuttal.server)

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
                conn_id: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'error')
            .expectClosed();
    });

    it('plugin may deny valid login', async () => {
        expect.assertions(0);
        event.listen('userauth', priority.EARLY, (e) => {
            e.cancelled = true;
        });

        await connect_test_ws(rebuttal.server)

            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'error')
            .expectClosed();
    });
});
