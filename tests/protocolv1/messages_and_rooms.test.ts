/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import {
    create_test_fixture,
    type test_fixture,
} from './../typed_server.ts';
import iconv_lite from 'iconv-lite';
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
                req_id: 'msg-1',
                room_id: room.id,
                message: {
                    text: 'test text',
                    tags: [],
                    url: [],
                    attachment: [],
                    reply: [],
                },
            })
            .waitForAllJson(
                [
                    (reply) =>
                        reply.type === 'message_receipt' &&
                        reply.req_id === 'msg-1' &&
                        reply.ref?.room_id === room.id,
                    (reply) =>
                        reply.type === 'send_message' &&
                        reply.message.ref.room_id === room.id &&
                        reply.message.text === 'test text',
                ],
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
                        ref: {
                            room_id: room_prefilled.id,
                            idx: 0,
                        },
                        user_id: user.id,
                        text: 'Message 0',
                        user_name: '',
                        tags: [],
                        url: [],
                        attachment: [],
                        reply: [],
                        reacts: {},
                        type: null,
                        img: '',
                        created_at: expect.any(Number),
                        edited_at: null,
                    });
                    expect(reply.messages[4]).toEqual({
                        ref: {
                            room_id: room_prefilled.id,
                            idx: 4,
                        },
                        user_id: user.id,
                        text: 'Message 4',
                        user_name: '',
                        tags: [],
                        url: [],
                        attachment: [],
                        reply: [],
                        reacts: {},
                        type: null,
                        img: '',
                        created_at: expect.any(Number),
                        edited_at: null,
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
                    ref: {
                        idx: 0,
                        room_id: room_prefilled.id,
                    },
                    text: 'test text',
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
                ref: {
                    room_id: room_prefilled.id,
                    idx: 0,
                },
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

    it('replys remain stable across parent edits and deletions', async () => {
        expect.hasAssertions();
        const parent_ref = { room_id: room_prefilled.id, idx: 0 };
        const second_parent_ref = { room_id: room_prefilled.id, idx: 2 };
        let reply_idx = -1;

        await fx
            .connect_v1()
            .sendJson({
                type: 'message',
                req_id: 'reply-msg-1',
                room_id: room_prefilled.id,
                message: {
                    text: 'replying to two messages',
                    tags: [],
                    url: [],
                    attachment: [],
                    reply: [parent_ref, second_parent_ref],
                },
            })
            .waitForJson(
                (reply) => {
                    if (
                        reply.type !== 'message_receipt' ||
                        reply.req_id !== 'reply-msg-1' ||
                        !reply.ref
                    ) {
                        return false;
                    }
                    reply_idx = reply.ref.idx;
                    return true;
                },
                { timeout: 1000 },
            )
            .waitForJson(
                (reply) => {
                    if (
                        reply.type !== 'send_message' ||
                        reply.message.ref.idx !== reply_idx
                    ) {
                        return false;
                    }
                    expect(reply.message.reply).toEqual([parent_ref, second_parent_ref]);
                    return true;
                },
                { timeout: 1000 },
            )
            // Edit parent message idx 0 and remove parent message idx 2
            .sendJson({
                type: 'update_message',
                message: {
                    ref: parent_ref,
                    text: 'edited parent message',
                },
            })
            .waitForJson(
                (reply) => reply.type === 'update_text' && reply.room_id === room_prefilled.id,
                { timeout: 1000 },
            )
            .sendJson({
                type: 'remove_message',
                ref: {
                    room_id: second_parent_ref.room_id,
                    idx: second_parent_ref.idx,
                },
            })
            .waitForJson(
                (reply) => reply.type === 'update_text' && reply.room_id === room_prefilled.id,
                { timeout: 1000 },
            )
            .sendJson({
                type: 'get_messages',
                room_id: room_prefilled.id,
                segment: undefined,
            })

            .waitForJson(
                (reply) => {
                    if (reply.type !== 'update_text' || reply.room_id !== room_prefilled.id) {
                        return false;
                    }
                    const saved_reply = reply.messages.find((m) => m.ref.idx === reply_idx);
                    if (!saved_reply) {
                        return false;
                    }
                    expect(saved_reply.reply).toEqual([parent_ref, second_parent_ref]);
                    return true;
                },
                { timeout: 1000 },
            )

            .close()
            .expectClosed();
    });

    it('updating older message', async () => {
        expect.hasAssertions();
        const room_id = fx.rooms.prefilled.id;
        const target_idx = 2;
        const edited_text = 'Edited historical message 2';

        await fx
            .connect_v1()
            .sendJson({
                type: 'update_message',
                message: {
                    ref: { room_id, idx: target_idx },
                    text: edited_text,
                },
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'update_text' || r.room_id !== room_id) {
                        return false;
                    }
                    expect(r.segment).toBe(0);
                    expect(r.messages).toHaveLength(5);
                    const edited = r.messages.find((m) => m.ref.idx === target_idx);
                    expect(edited).toBeDefined();
                    expect(edited?.text).toBe(edited_text);
                    expect(typeof edited?.edited_at).toBe('number');
                    expect(edited?.edited_at).not.toBeNull();
                    return true;
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });
});
