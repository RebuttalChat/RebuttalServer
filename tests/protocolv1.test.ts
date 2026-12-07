/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { type rebuttal } from '../types.ts';
import { create_rebuttal } from '../server.ts';
import { connect_test_ws } from './typed_server.ts';
import iconv_lite from 'iconv-lite';
import fs from 'fs';
import assert from 'assert';
import { type v1_shared_message_real, type v1_shared_room, type v1_shared_user } from '../protocol/iface/v1/shared.iface.ts';
import { expect } from '@jest/globals';
import { v4 as uuidv4 } from 'uuid';
import { AccountStorage } from '../storage/types.ts';

iconv_lite.encodingExists('foo');

describe('protocol v1', () => {
    let rebuttal: rebuttal | null = null;
    const device1 = {
        os: 'Linux',
        client: 'RebuttalDesktop',
        type: 'desktop' as const,
    };
    const device2 = {
        os: 'Linux',
        client: 'RebuttalWebapp',
        type: 'desktop' as const,
    };
    const admin_password = 'IHaveThisAmazingAdminPasswordForTesting';
    const room_voice = {
        id: uuidv4(),
        name: 'voiceroom',
        type: 'voice',
        position: 3,
    };
    const room = {
        id: uuidv4(),
        name: 'testroom',
        type: 'text',
        position: 2,
    };
    const room_prefilled = {
        id: uuidv4(),
        name: 'fullroom',
        type: 'text',
        position: 1,
    };
    const user = {
        id: uuidv4(),
        name: 'testadmin',
        email: 'test.admin@example.com',
        password_hash: "",
        group: 'admin',
    };
    beforeAll(async () => {
        const config = {
            storage: 'json',
            port: 9000,
            servername: 'testing server',
            serverimg: 'img/server.png',
            gravatarfallback: 'monsterid',
            url: 'https://localhost:9000/',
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
        await rebuttal?.storage.createAccount(user, admin_password);
        await rebuttal?.storage.createRoom(room);
        await rebuttal?.storage.createRoom(room_voice);
        await rebuttal?.storage.createRoom(room_prefilled);

        for (let i = 0; i < 100; i++) {
            const message: v1_shared_message_real = {
                room_id: room_prefilled.id,
                user_id: user.id,
                text: 'Message ' + i,
                user_name: user.name,
                tags: [],
                url: null,
                type: null,
                img: null,
                idx: null,
                width: null,
                height: null
            };
            await rebuttal?.storage.addNewMessage(message);
        }
    });

    beforeEach((done) => {
        rebuttal?.listen(0, 'localhost', done);
    });

    afterEach((done) => {
        rebuttal?.close(done);
    });
    it('userlist sent after login', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);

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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_users' && reply.user_list.length == 2,
                { timeout: 50 },
            )
            .close()
            .expectClosed();
    });

    // TODO Compare actually existant rooms. Somehow github testing gets a different answer to local...
    it('roomlist sent after login', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_rooms' && reply.room_list.length > 0,
                { timeout: 50 },
            )
            .close()
            .expectClosed();
    });

    it('user permissions are sent after login', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_perms' && reply.perms.length > 0,
                { timeout: 50 },
            )
            .close()
            .expectClosed();
    });

    it('sending a message to a text room', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_rooms' && reply.room_list.length > 0,
                { timeout: 50 },
            )
            .sendJson({
                type: 'message',
                file_name: null,
                raw_file: null,
                room_id: room.id,
                message: { text: 'test text', tags: [], url: null },
            })
            .waitForJson(
                (reply) =>
                    reply.type == 'send_message' &&
                    reply.room_id == room.id &&
                    reply.message.text === 'test text',
                { timeout: 50 },
            )
            .close()
            .expectClosed();
    });

    it('sending an image to a text room', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_rooms' && reply.room_list.length > 0,
                { timeout: 50 },
            )
            .sendJson({
                type: 'message',
                room_id: room.id,
                message: { text: 'test text', tags: [], url: null },
                raw_file: fs.readFileSync('./tests/white.b64').toString(),
                file_name: 'white.png',
            })
            .waitForJson(
                (reply) =>
                    reply.type == 'send_message' &&
                    reply.room_id == room.id &&
                    reply.message.text === 'test text' &&
                    reply.message.img !== null && reply.message.img.startsWith(
                        'uploads/' + user.id + '/whitepng',
                    ) &&
                    reply.message.width == 128 &&
                    reply.message.height == 128,
                { timeout: 50 },
            )
            .close()
            .expectClosed();
    });

    it('sending a message with an intentionally wrong user_id is overridden', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_rooms' && reply.room_list.length > 0,
                { timeout: 50 },
            )
            .sendJson({
                type: 'message',
                room_id: room.id,
                file_name: null,
                raw_file: null,
                message: { text: 'test text', tags: [], url: null },
            })
            .waitForJson(
                (reply) =>
                    reply.type == 'send_message' &&
                    reply.room_id == room.id &&
                    reply.message.text === 'test text' &&
                    reply.message.user_id == user.id,
                { timeout: 50 },
            )
            .close()
            .expectClosed();
    });

    it('generate invite', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login' && reply.success)
            .sendJson({ type: 'invite', group_name: 'user' })
            .waitForJson((reply) => reply.type === 'invite', {

                timeout: 50,
            })
            .close()
            .expectClosed();
    });

    it('request most recent chat', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login')
            .sendJson({
                type: 'get_messages',
                room_id: room_prefilled.id,
                segment: undefined,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_text' &&
                    reply.messages.length > 0,
                { timeout: 50 },
            )
            .close()
            .expectClosed();
    });

    it('request historical chat', async () => {
        expect.hasAssertions();
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .expectJson((reply) => reply.type === 'login')
            .sendJson({
                type: 'get_messages',
                room_id: room_prefilled.id,
                segment: 0,
            })
            .waitForJson(
                // TODO This test is brittle, it accidentally checks the order of indexes in objects, which is not intended.
                (reply) => {
                    if (reply.type !== "update_text") {
                        return false;
                    }
                    expect(reply.messages[0]).toEqual({
                        room_id: room_prefilled.id,
                        user_id: user.id,
                        text: 'Message 0',
                        user_name: user.name,
                        tags: [],
                        url: null,
                        type: null,
                        img: null,
                        idx: 0,
                        width: null,
                        height: null,
                    });
                    expect(reply.messages[4]).toEqual({
                        room_id: room_prefilled.id,
                        user_id: user.id,
                        text: 'Message 4',
                        user_name: user.name,
                        tags: [],
                        url: null,
                        type: null,
                        img: null,
                        idx: 4,
                        width: null,
                        height: null,
                    });
                    return true;
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('join, check, and leave a voice room', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((reply) => reply.type === 'update_rooms', {

                timeout: 1000,
            })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForJson((reply) => reply.type === 'join_room', {

                timeout: 1000,
            })
            .sendJson({ type: 'leave_room' })
            .waitForJson((reply) => reply.type === 'leave_room', {

                timeout: 1000,
            })
            .close()
            .expectClosed();
    });

    it('can initiate a livestream', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((reply) => reply.type === 'update_rooms', {

                timeout: 1000,
            })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForJson((reply) => reply.type === 'join_room', {

                timeout: 1000,
            })
            .sendJson({
                type: 'go_live',
                live_state: true,
                live_label: 'Terminal - yarn test',
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'go_live' &&
                    reply.user_id === user.id &&
                    reply.live_state &&
                    reply.live_label == 'Terminal - yarn test',
                { timeout: 1000 },
            )
            .sendJson({ type: 'go_live', live_state: false, live_label: '' })
            .waitForJson(
                (reply) =>
                    reply.type === 'go_live' &&
                    reply.user_id === user.id &&
                    !reply.live_state,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can request viewing of a stream', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((reply) => reply.type === 'update_rooms', {

                timeout: 1000,
            })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForJson((reply) => reply.type === 'join_room', {

                timeout: 1000,
            })
            .sendJson({
                type: 'go_live',
                live_state: true,
                live_label: 'Terminal - yarn test',
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'go_live' &&
                    reply.user_id === user.id &&
                    reply.live_state &&
                    reply.live_label == 'Terminal - yarn test',
                { timeout: 1000 },
            )
            .sendJson({
                type: 'let_me_see',
                to_user_id: user.id,
                message: true,
            })
            .waitForJson(
                (reply) =>
                    reply.type == 'let_me_see' &&
                    reply.message == true,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can create room', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((reply) => reply.type === 'update_rooms', {

                timeout: 1000,
            })
            .sendJson({
                type: 'create_room',
                room_name: 'new_room',
                room_type: 'text',
                position: 42,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_rooms' && reply.room_list.length >= 4,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });
    it('can rename user', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((reply) => reply.type === 'update_users', {

                timeout: 1000,
            })
            .sendJson({
                type: 'update_user',
                user_name: 'cucumber',
                user_id: user.id,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_users' &&
                    reply.user_list.filter(
                        (user: v1_shared_user) => user.name === 'cucumber',
                    ).length == 1,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can remove user', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
        const kicking_user: AccountStorage = {
            id: uuidv4(),
            name: 'kickee',
            password_hash: '',
            email: 'kickee@example.com',
            group: 'none',
        };
        await rebuttal?.storage.createAccount(kicking_user, 'kick987650');
        await connect_test_ws(rebuttal.server)
            .exec(async () => {
                assert(rebuttal !== null);
                await connect_test_ws(rebuttal.server)
                    .expectJson(
                        (reply) =>
                            reply.type === 'connect' &&
                            reply.protocols.includes('v1'),
                    )
                    .sendJson({
                        type: 'login',
                        email: kicking_user.email,
                        password: '',
                        protocol: 'v1',
                        conn_uuid: uuidv4(),
                        device: device1,
                    })
                    .expectClosed();
            })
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
                device: device2,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_users' &&
                    reply.user_list.filter((u: v1_shared_user) => u.name == 'kickee')
                        .length == 1,
                {
                    timeout: 1000,
                },
            )
            .sendJson({ type: 'remove_user', user_id: kicking_user.id, with_vengeance: false })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_users' &&
                    reply.user_list.filter(
                        (u: v1_shared_user) => u.name === 'kickee',
                    ).length == 0,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });


    it('can remove room', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
        const created_room_id = (await rebuttal.storage.getAllRooms()).filter(
            (room) => room.name === 'new_room',
        )[0].id;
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((reply) => reply.type === 'update_rooms', {

                timeout: 1000,
            })
            .sendJson({ type: 'remove_room', room_id: created_room_id })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_rooms' &&
                    reply.room_list.filter(
                        (room: v1_shared_room) => room.name === 'new_room',
                    ).length == 0,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can update message text', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_rooms' && reply.room_list.length > 0,
                { timeout: 50 },
            )
            .sendJson({
                type: 'update_message',
                message: {
                    text: 'test text',
                    idx: 0,
                    room_id: room_prefilled.id,
                },
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_text',
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can remove message', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_rooms' && reply.room_list.length > 0,
                { timeout: 50 },
            )
            .sendJson({
                type: 'remove_message',
                room_id: room_prefilled.id,
                message_id: 0,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_text' &&
                    reply.room_id === room_prefilled.id,
                {

                    timeout: 1000,
                },
            )
            .close()
            .expectClosed();
    });
    it('sends cached chatdev to new v1 clients', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);

        const second_user = {
            id: uuidv4(),
            name: 'testuser2',
            email: 'test.user2@example.com',
            password_hash: '',
            group: 'admin',
        };
        const second_user_password = 'test_password_123';
        await rebuttal.storage.createAccount(second_user, second_user_password);

        let admin_user_id: string | undefined;
        let resolve_client1_ready!: () => void;
        const client1_ready = new Promise<void>((res) => {
            resolve_client1_ready = res;
        });

        let resolve_client2_done!: () => void;
        const client2_done = new Promise<void>((res) => {
            resolve_client2_done = res;
        });

        const client1 = connect_test_ws(rebuttal.server)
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
            .waitForJson((reply) => {
                if (
                    reply.type === 'login' &&
                    reply.success
                ) {
                    admin_user_id = user.id;
                    return true;
                }
                return false;
            })
            .sendJson({
                type: 'chat_dev',
                video: true,
                audio: false,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'chat_dev' &&
                    reply.user_id === admin_user_id &&
                    reply.video === true &&
                    reply.audio === false,
                { timeout: 50 },
            )
            .exec(async () => {
                resolve_client1_ready();
                await client2_done;
            })
            .close()
            .expectClosed();

        await client1_ready;

        const client2 = connect_test_ws(rebuttal.server)

            .expectJson(
                (reply) =>
                    reply.type === 'connect' && reply.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: second_user.email,
                password: second_user_password,
                protocol: 'v1',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'chat_dev' &&
                    reply.user_id === admin_user_id &&
                    reply.video === true &&
                    reply.audio === false,
                { timeout: 50 },
            )
            .exec(() => {
                resolve_client2_done();
            })
            .close()
            .expectClosed();

        await Promise.all([client1, client2]);
    });

    it('can create and update usergroup', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((reply) => reply.type === 'update_groups', {

                timeout: 1000,
            })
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
                    reply.groups['testgroup'].length == 2,
                { timeout: 1000 },
            )

            .close()
            .expectClosed();
    });

    it('can remove usergroup', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((reply) => reply.type === 'update_groups', {

                timeout: 1000,
            })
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
    it('can set usergroup', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((reply) => reply.type === 'update_users', {
                timeout: 1000,
            })
            .sendJson({
                type: 'set_user_group',
                user_id: user.id,
                group_name: 'user',
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_perms' && reply.perms.length == 2,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can change chat device states', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((reply) => reply.type === 'update_rooms', {

                timeout: 1000,
            })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForJson((reply) => reply.type === 'join_room', {

                timeout: 1000,
            })
            .sendJson({ type: 'chat_dev', video: true, audio: true })
            .waitForJson(
                (reply) =>
                    reply.type === 'chat_dev' &&
                    reply.video === true &&
                    reply.audio === true,
                { timeout: 1000 },
            )
            .sendJson({ type: 'chat_dev', video: false, audio: true })
            .waitForJson(
                (reply) =>
                    reply.type === 'chat_dev' &&
                    reply.video === false &&
                    reply.audio === true,
                { timeout: 1000 },
            )
            .sendJson({ type: 'chat_dev', video: true, audio: false })
            .waitForJson(
                (reply) =>
                    reply.type === 'chat_dev' &&
                    reply.video === true &&
                    reply.audio === false,
                { timeout: 1000 },
            )
            .sendJson({ type: 'chat_dev', video: false, audio: false })
            .waitForJson(
                (reply) =>
                    reply.type === 'chat_dev' &&
                    reply.video === false &&
                    reply.audio === false,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can toggle talking state', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);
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
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((reply) => reply.type === 'update_rooms', {

                timeout: 50,
            })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForJson((reply) => reply.type === 'join_room', {

                timeout: 50,
            })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .sendJson({ type: 'talking', talking: true })
            .waitForJson(
                (reply) => reply.type === 'room_talking' && reply.talking === true,
                { timeout: 50 },
            )
            .sendJson({ type: 'talking', talking: false })
            .waitForJson(
                (reply) => reply.type === 'room_talking' && reply.talking === false,
                { timeout: 50 },
            )

            .close()
            .expectClosed();
    });
    it('joining a voice room on a second connection leaves the previous connection first', async () => {
        expect.assertions(0);
        assert(rebuttal !== null);

        const ws1 = connect_test_ws(rebuttal.server)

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
            .waitForJson((reply) => reply.type === 'update_rooms', {
                timeout: 1000,
            })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForJson(
                (reply) =>
                    reply.type === 'join_room' &&
                    reply.user_id === user.id &&
                    reply.room_id === room_voice.id,
                { timeout: 1000 },
            );

        const ws2 = connect_test_ws(rebuttal.server)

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
            .waitForJson(
                (reply) =>
                    reply.type === 'update_rooms' &&
                    reply.room_list.some(
                        (r: v1_shared_room) =>
                            r.id === room_voice.id &&
                            r.user_list.some((u) => u.id === user.id),
                    ),
                { timeout: 1000 },
            )
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            // Must receive leave_room for the first connection BEFORE join_room for the second
            .waitForJson(
                (reply) =>
                    reply.type === 'leave_room' &&
                    reply.user_id === user.id &&
                    reply.room_id === room_voice.id,
                { timeout: 1000 },
            )
            .waitForJson(
                (reply) =>
                    reply.type === 'join_room' &&
                    reply.user_id === user.id &&
                    reply.room_id === room_voice.id,
                { timeout: 1000 },
            );

        await Promise.all([
            ws1
                .waitForJson(
                    (reply) =>
                        reply.type === 'leave_room' &&
                        reply.user_id === user.id &&
                        reply.room_id === room_voice.id,
                    { timeout: 1000 },
                )
                .close()
                .expectClosed(),
            ws2
                .sendJson({ type: 'leave_room' })
                .waitForJson((reply) => reply.type === 'leave_room', {
                    timeout: 1000,
                })
                .close()
                .expectClosed(),
        ]);
    });
    it('drops chatdev from non-voice connection when user is in a voice room elsewhere', async () => {
        expect.hasAssertions();
        assert(rebuttal !== null);

        const peer_user: AccountStorage = {
            id: uuidv4(),
            name: 'voicepeer',
            password_hash: '',
            email: 'voice.peer@example.com',
            group: 'user',
        };
        await rebuttal.storage.createAccount(peer_user, 'PeerPassword123');

        const voice_session = connect_test_ws(rebuttal.server)

            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForJson((r) => r.type === 'join_room', { timeout: 1000 })
            .sendJson({ type: 'chat_dev', video: true, audio: true })
            .waitForJson(
                (r) =>
                    r.type === 'chat_dev' &&
                    r.user_id === user.id &&
                    r.video === true,
                { timeout: 1000 },
            );

        const idle_session = connect_test_ws(rebuttal.server)

            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 })
            .sendJson({ type: 'chat_dev', video: false, audio: false });

        await Promise.all([
            voice_session.close().expectClosed(),
            idle_session.close().expectClosed(),
        ]);

        expect(rebuttal.chatdevStates.get(user.id)).toEqual({
            video: true,
            audio: true,
        });
    });
    it('routes video and let_me_see only to the voice-room connection of a multi-logged-in user', async () => {
        expect.hasAssertions();
        assert(rebuttal !== null);

        const voice_session = connect_test_ws(rebuttal.server)

            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForJson((r) => r.type === 'join_room', { timeout: 1000 });

        const idle_session = connect_test_ws(rebuttal.server)

            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_uuid: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 })
            .exec(() => {
                assert(rebuttal !== null);
                const voice_conns = rebuttal.connections.filter(
                    (c) => c.id === user.id && c.current_room === room_voice.id,
                );
                expect(voice_conns).toHaveLength(1);
            });

        await Promise.all([
            voice_session
                .sendJson({
                    type: 'video',
                    to_user_id: user.id,
                    payload: { renegotiate: 'main' },
                })
                .waitForJson(
                    (r) =>
                        r.type === 'video' &&
                        r.from_user_id === user.id &&
                        typeof r.payload === 'object' &&
                        r.payload != null &&
                        'renegotiate' in r.payload &&
                        r.payload?.renegotiate === 'main',
                    { timeout: 1000 },
                )
                .sendJson({
                    type: 'let_me_see',
                    to_user_id: user.id,
                    message: true,
                })
                .waitForJson(
                    (r) => r.type === 'let_me_see' && r.message === true,
                    { timeout: 1000 },
                )
                .sendJson({ type: 'leave_room' })
                .waitForJson((r) => r.type === 'leave_room', { timeout: 1000 })
                .close()
                .expectClosed(),
            idle_session
                .waitForJson((r) => r.type === 'leave_room', { timeout: 1000 })
                .close()
                .expectClosed(),
        ]);
    });

    it('enrolls and disables 2FA and revokes trusted devices over v1', async () => {
        expect.hasAssertions();
        assert(rebuttal !== null);
        const { generate_totp_code } = await import('../totp.ts');

        const twofa_user: AccountStorage = {
            id: uuidv4(),
            name: 'v1twofa',
            email: 'v1twofa@example.com',
            password_hash: '',
            group: 'user',
        };
        const twofa_pass = 'V1TwoFactorPassword123';
        await rebuttal.storage.createAccount(twofa_user, twofa_pass);

        const primary_conn = uuidv4();
        const secondary_conn = uuidv4();
        let enrolled_secret = '';

        await connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: twofa_user.email,
                password: twofa_pass,
                protocol: 'v1',
                conn_uuid: secondary_conn,
                device: device2,
            })
            .waitForJson((r) => r.type === 'update_devices', { timeout: 1000 })
            .sendJson({ type: 'begin_two_factor_setup' })
            .waitForJson(
                (r) => {
                    if (r.type === 'two_factor_setup_challenge') {
                        enrolled_secret = r.secret;
                        return true;
                    }
                    return false;
                },
                { timeout: 1000 },
            )
            .exec(() => {
                expect(enrolled_secret.length).toBeGreaterThan(10);
                assert(rebuttal !== null);
                const sock = rebuttal.connections.find((c) => c.conn_uuid === secondary_conn);
                sock?.emit(
                    'message',
                    Buffer.from(
                        JSON.stringify({
                            type: 'confirm_two_factor_setup',
                            code: generate_totp_code(enrolled_secret),
                        }),
                    ),
                    false,
                );
            })
            .waitForJson(
                (r) => r.type === 'two_factor_status' && r.enabled === true,
                { timeout: 1000 },
            )
            .exec(() => {
                assert(rebuttal !== null);
                const sock = rebuttal.connections.find((c) => c.conn_uuid === secondary_conn);
                sock?.emit(
                    'message',
                    Buffer.from(
                        JSON.stringify({
                            type: 'disable_two_factor',
                            password: twofa_pass,
                            code: generate_totp_code(enrolled_secret),
                        }),
                    ),
                    false,
                );
            })
            .waitForJson(
                (r) => r.type === 'two_factor_status' && r.enabled === false,
                { timeout: 1000 },
            )
            .exec(async () => {
                assert(rebuttal !== null);
                await connect_test_ws(rebuttal.server)
                    .expectJson((r) => r.type === 'connect')
                    .sendJson({
                        type: 'login',
                        email: twofa_user.email,
                        password: twofa_pass,
                        protocol: 'v1',
                        conn_uuid: primary_conn,
                        device: device1,
                    })
                    .waitForJson(
                        (r) =>
                            r.type === 'update_devices' &&
                            r.devices.some((d) => d.conn_uuid === secondary_conn),
                        { timeout: 1000 },
                    )
                    .sendJson({
                        type: 'revoke_device',
                        conn_uuid: secondary_conn,
                    })
                    .waitForJson(
                        (r) =>
                            r.type === 'update_devices' &&
                            !r.devices.some((d) => d.conn_uuid === secondary_conn),
                        { timeout: 1000 },
                    )
                    .close()
                    .expectClosed();
            })
            .expectClosed();

        expect(enrolled_secret.length).toBeGreaterThan(10);

        await connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: twofa_user.email,
                password: twofa_pass,
                protocol: 'v1',
                conn_uuid: primary_conn,
                device: device1,
            })
            .waitForJson(
                (r) =>
                    r.type === 'update_devices' &&
                    r.devices.some((d: { conn_uuid: string }) => d.conn_uuid === secondary_conn),
                { timeout: 1000 },
            )
            .sendJson({
                type: 'revoke_device',
                conn_uuid: secondary_conn,
            })
            .waitForJson(
                (r) =>
                    r.type === 'update_devices' &&
                    !r.devices.some((d: { conn_uuid: string }) => d.conn_uuid === secondary_conn),
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

    });


    // Window Input & Context menus are a big enough subject to require their own tests
});
