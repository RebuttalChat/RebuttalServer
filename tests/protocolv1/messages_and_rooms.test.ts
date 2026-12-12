/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import {
    create_test_fixture,
    type test_fixture,
} from './../typed_server.ts';
import iconv_lite from 'iconv-lite';
import fs from 'fs';
import { type v1_shared_room } from '../../protocol/iface/v1/shared.iface.ts';
import { expect } from '@jest/globals';
import { v4 as uuidv4 } from 'uuid';

iconv_lite.encodingExists('foo');
describe('protocol v1 text', () => {
    let fx!: test_fixture;
    let rebuttal!: test_fixture['rebuttal'];
    let room!: test_fixture['rooms']['text'];
    let room_prefilled!: test_fixture['rooms']['prefilled'];
    let user!: test_fixture['admin_user'];

    beforeEach(async () => {
        fx = await create_test_fixture({ seed_messages: true });
        rebuttal = fx.rebuttal;
        room = fx.rooms.text;
        room_prefilled = fx.rooms.prefilled;
        user = fx.admin_user;
    });

    afterEach(async () => {
        await fx.teardown();
    });

    it('sending a message to a text room', async () => {
        expect.assertions(0);
        await fx
            .connect_v1()
            .sendJson({
                type: 'message',
                file_name: null,
                raw_file: null,
                room_id: room.id,
                message: { text: 'test text', tags: [], url: null },
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'send_message' &&
                    reply.room_id === room.id &&
                    reply.message.text === 'test text',
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('request most recent chat', async () => {
        expect.assertions(0);
        await fx
            .connect_v1()
            .sendJson({
                type: 'get_messages',
                room_id: room_prefilled.id,
                segment: undefined,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_text' &&
                    reply.messages.length > 0,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('request historical chat', async () => {
        expect.hasAssertions();
        await fx
            .connect_v1()
            .sendJson({
                type: 'get_messages',
                room_id: room_prefilled.id,
                segment: 0,
            })
            .waitForJson(
                (reply) => {
                    if (reply.type !== 'update_text') {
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

    it('can create room', async () => {
        expect.assertions(0);
        await fx
            .connect_v1()
            .sendJson({
                type: 'create_room',
                room_name: 'new_room',
                room_type: 'text',
                position: 42,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_rooms' &&
                    reply.room_list.some((r: v1_shared_room) => r.name === 'new_room'),
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can remove room', async () => {
        expect.assertions(0);
        const created_room_id = uuidv4();
        await rebuttal.storage.createRoom({
            id: created_room_id,
            name: 'new_room',
            type: 'text',
            position: 42,
        });
        await fx
            .connect_v1()
            .sendJson({ type: 'remove_room', room_id: created_room_id })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_rooms' &&
                    !reply.room_list.some((r: v1_shared_room) => r.id === created_room_id),
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can update message text', async () => {
        expect.assertions(0);
        await fx
            .connect_v1()
            .sendJson({
                type: 'update_message',
                message: {
                    text: 'test text',
                    idx: 0,
                    room_id: room_prefilled.id,
                },
            })
            .waitForJson(
                (reply) => reply.type === 'update_text',
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('can remove message', async () => {
        expect.assertions(0);
        await fx
            .connect_v1()
            .sendJson({
                type: 'remove_message',
                room_id: room_prefilled.id,
                message_id: 0,
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'update_text' &&
                    reply.room_id === room_prefilled.id,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('sending an image to a text room', async () => {
        expect.assertions(0);
        await fx
            .connect_v1()
            .sendJson({
                type: 'message',
                room_id: room.id,
                message: { text: 'test text', tags: [], url: null },
                raw_file: fs.readFileSync('./tests/white.b64').toString(),
                file_name: 'white.png',
            })
            .waitForJson(
                (reply) =>
                    reply.type === 'send_message' &&
                    reply.room_id === room.id &&
                    reply.message.text === 'test text' &&
                    reply.message.img !== null &&
                    reply.message.img.startsWith('/uploads/' + user.id + '/whitepng') &&
                    reply.message.width === 128 &&
                    reply.message.height === 128,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

});