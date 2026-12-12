import {
    connect_test_ws,
    create_test_fixture,
    test_devices,
    type test_fixture,
} from './../typed_server.ts';
import iconv_lite from 'iconv-lite';
import { type v1_shared_user } from '../../protocol/iface/v1/shared.iface.ts';
import { expect } from '@jest/globals';
import { v4 as uuidv4 } from 'uuid';
import { AccountStorage } from '../../storage/types.ts';

iconv_lite.encodingExists('foo');
describe('protocol v1 sessions', () => {
    let fx!: test_fixture;

    beforeEach(async () => {
        fx = await create_test_fixture();
    });

    afterEach(async () => {
        await fx.teardown();
    });

    it('userlist sent after login', async () => {
        expect.assertions(0);
        await fx
            .connect_v1({ wait_for_ready: false })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_users' && reply.user_list.length === 2,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('roomlist sent after login', async () => {
        expect.assertions(0);
        await fx
            .connect_v1({ wait_for_ready: false })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_rooms' && reply.room_list.length > 0,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('user permissions are sent after login', async () => {
        expect.assertions(0);
        await fx
            .connect_v1({ wait_for_ready: false })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_perms' && reply.perms.length > 0,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('generate invite', async () => {
        expect.assertions(0);
        await fx
            .connect_v1({ wait_for_ready: false })
            .expectJson((reply) => reply.type === 'login' && reply.success)
            .sendJson({ type: 'invite', group_name: 'user' })
            .waitForJson((reply) => reply.type === 'invite', {
                timeout: 1000,
            })
            .close()
            .expectClosed();
    });

    it('can rename user', async () => {
        expect.assertions(0);
        await fx
            .connect_v1()
            .sendJson({
                type: 'update_user',
                user_name: 'cucumber',
                user_id: fx.admin_user.id,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_users' &&
                    reply.user_list.filter(
                        (u: v1_shared_user) => u.name === 'cucumber',
                    ).length === 1,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can remove user', async () => {
        expect.assertions(0);
        const kicking_user: AccountStorage = {
            id: uuidv4(),
            name: 'kickee',
            password_hash: '',
            email: 'kickee@example.com',
            group: 'none',
        };
        await fx.rebuttal.storage.createAccount(kicking_user, 'kick987650');
        await connect_test_ws(fx.rebuttal.server)
            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: kicking_user.email,
                password: '',
                protocol: 'v1',
                conn_id: uuidv4(),
                device: test_devices.desktop,
            })
            .expectClosed();

        await fx
            .connect_v1({ device: test_devices.webapp })
            .sendJson({
                type: 'remove_user',
                user_id: kicking_user.id,
                with_vengeance: false,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_users' &&
                    reply.user_list.filter(
                        (u: v1_shared_user) => u.name === 'kickee',
                    ).length === 0,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can set usergroup', async () => {
        expect.assertions(0);
        await fx
            .connect_v1()
            .sendJson({
                type: 'set_user_group',
                user_id: fx.admin_user.id,
                group_name: 'user',
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_perms' && reply.perms.length === 2,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can remove usergroup', async () => {
        expect.assertions(0);
        await fx.rebuttal.storage.createGroup('testgroup');
        await fx
            .connect_v1()
            .sendJson({ type: 'remove_group', group_name: 'testgroup' })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_groups' &&
                    !('testgroup' in reply.groups),
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can create and update usergroup', async () => {
        expect.assertions(0);
        await fx
            .connect_v1()
            .sendJson({ type: 'create_group', group_name: 'testgroup' })
            .sendJson({
                type: 'update_group',
                group_name: 'testgroup',
                changes: [{ add: 'candoaloop' }, { add: 'canfly' }],
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_groups' &&
                    'testgroup' in reply.groups &&
                    reply.groups['testgroup'].length === 2,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });
});