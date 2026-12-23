import { v4 as uuidv4 } from 'uuid';
import { expect } from '@jest/globals';
import iconv_lite from 'iconv-lite';
import {
    create_test_fixture,
    test_devices,
    type test_fixture,
} from './../typed_server.ts';
import type { AccountStorage } from '../../storage/types.ts';
import type { any_stc_packet } from '../../protocol/iface/all.iface.ts';
import type { v1_shared_room, v1_shared_user } from '../../protocol/iface/v1/shared.iface.ts';

iconv_lite.encodingExists('foo');

describe('protocol v1 private rooms & seen privacy', () => {
    let fx!: test_fixture;
    let dabid!: AccountStorage;
    let crag!: AccountStorage;
    let outsider!: AccountStorage;
    const user_pass = 'PrivateRoomTestPass123!';

    beforeEach(async () => {
        fx = await create_test_fixture();

        dabid = {
            id: uuidv4(),
            name: 'dabid',
            email: 'dabid.private@example.com',
            password_hash: '',
            group: 'user',
        };
        crag = {
            id: uuidv4(),
            name: 'crag',
            email: 'crag.private@example.com',
            password_hash: '',
            group: 'user',
        };
        outsider = {
            id: uuidv4(),
            name: 'outsider',
            email: 'outsider.private@example.com',
            password_hash: '',
            group: 'user',
        };

        await fx.rebuttal.storage.createAccount(dabid, user_pass);
        await fx.rebuttal.storage.createAccount(crag, user_pass);
        await fx.rebuttal.storage.createAccount(outsider, user_pass);
    });

    afterEach(async () => {
        await fx.teardown();
    });

    it('creates a private room, deduplicates repeat requests, and notifies admin', async () => {
        expect.hasAssertions();
        let dm_room_id = '';
        const outsider_packets: any_stc_packet[] = [];
        const admin_packets: any_stc_packet[] = [];

        const outsider_ws = fx.connect_v1({
            email: outsider.email,
            password: user_pass,
            device: test_devices.webapp,
        });
        const admin_ws = fx.connect_v1({
            device: test_devices.webapp,
        });

        await outsider_ws.exec(() => { });
        await admin_ws.exec(() => { });

        await fx
            .connect_v1({
                email: dabid.email,
                password: user_pass,
                device: test_devices.desktop,
            })
            .sendJson({
                type: 'create_private_room',
                room_type: 'text',
                members: [crag.id],
                req_id: 'dm-req-1',
            })
            .waitForAllJson(
                [
                    (r) => {
                        if (r.type !== 'private_room_receipt' || r.req_id !== 'dm-req-1') {
                            return false;
                        }
                        expect(r.room_id).toBeDefined();
                        dm_room_id = r.room_id ?? '';
                        return true;
                    },
                    (r) =>
                        r.type === 'update_rooms' &&
                        r.room_list.some(
                            (rm: v1_shared_room) =>
                                rm.owner === dabid.id &&
                                rm.members.includes(dabid.id) &&
                                rm.members.includes(crag.id),
                        ),
                ],
                { timeout: 1000 },
            )

            .sendJson({
                type: 'create_private_room',
                room_type: 'text',
                members: [crag.id],
                req_id: 'dm-req-2',
            })
            .waitForJson(
                (r) =>
                    r.type === 'private_room_receipt' &&
                    r.req_id === 'dm-req-2' &&
                    r.room_id === dm_room_id,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        // Dabid sends a private message in the DM while admin is connected
        await fx
            .connect_v1({
                email: dabid.email,
                password: user_pass,
                device: test_devices.desktop,
            })
            .sendJson({
                type: 'message',
                req_id: 'dm-secret-msg',
                room_id: dm_room_id,
                message: {
                    text: 'admin should not see this yet',
                    tags: [],
                    url: [],
                    attachment: [],
                    reply: [],
                },
            })
            .waitForJson(
                (r) => r.type === 'message_receipt' && r.req_id === 'dm-secret-msg',
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        // Admin receives private_room_overview metadata, cannot read history before joining, and gets no message leaks
        await admin_ws
            .waitForJson(
                (r) => {
                    admin_packets.push(r);
                    return (
                        r.type === 'private_room_overview' &&
                        r.rooms.some((rm: v1_shared_room) => rm.id === dm_room_id)
                    );
                },
                { timeout: 1000 },
            )
            .sendJson({
                type: 'get_messages',
                room_id: dm_room_id,
                segment: undefined,
            })
            .waitForJson(
                (r) => {
                    admin_packets.push(r);
                    return (
                        r.type === 'update_text' &&
                        r.room_id === dm_room_id &&
                        r.messages.length === 0
                    );
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        for (const pkt of admin_packets) {
            if (pkt.type === 'send_message') {
                expect(pkt.message.ref.room_id).not.toBe(dm_room_id);
            }
            if (pkt.type === 'update_text' && pkt.room_id === dm_room_id) {
                expect(pkt.messages).toHaveLength(0);
            }
        }

        await outsider_ws
            .sendJson({ type: 'list_uploads' })
            .waitForJson(
                (r) => {
                    outsider_packets.push(r);
                    return r.type === 'update_uploads';
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        for (const pkt of outsider_packets) {
            expect(pkt.type).not.toBe('private_room_overview');
            if (pkt.type === 'update_rooms') {
                expect(pkt.room_list.some((rm: v1_shared_room) => rm.id === dm_room_id)).toBe(false);
            }
        }
    });

    it('invites new members with a system message, supports owner kick and leave, and deletes room when empty', async () => {
        expect.hasAssertions();
        let private_room_id = '';

        await fx
            .connect_v1({
                email: dabid.email,
                password: user_pass,
                device: test_devices.desktop,
            })
            .sendJson({
                type: 'create_private_room',
                room_type: 'text',
                room_name: 'Secret Club',
                members: [crag.id],
                req_id: 'club-1',
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'private_room_receipt' || r.req_id !== 'club-1' || !r.room_id) {
                        return false;
                    }
                    private_room_id = r.room_id;
                    return true;
                },
                { timeout: 1000 },
            )
            // Crag invites outsider into the private room
            .sendJson(() => ({
                type: 'invite_private_room',
                room_id: private_room_id,
                user_ids: [outsider.id],
            }))
            .waitForJson(
                (r) =>
                    r.type === 'send_message' &&
                    r.message.ref.room_id === private_room_id &&
                    r.message.user_id === null &&
                    r.message.text.includes('outsider'),
                { timeout: 1000 },
            )
            // Owner Dabid kicks outsider
            .sendJson(() => ({
                type: 'leave_private_room',
                room_id: private_room_id,
                user_id: outsider.id,
            }))
            .waitForJson(
                (r) => {
                    if (r.type !== 'update_rooms') {
                        return false;
                    }
                    const rm = r.room_list.find((item: v1_shared_room) => item.id === private_room_id);
                    return Boolean(rm && !rm.members.includes(outsider.id));
                },
                { timeout: 1000 },
            )
            // Dabid leaves (ownership transfers to Crag)
            .sendJson(() => ({
                type: 'leave_private_room',
                room_id: private_room_id,
                user_id: dabid.id,
            }))
            .waitForJson(
                (r) =>
                    r.type === 'update_rooms' &&
                    !r.room_list.some((item: v1_shared_room) => item.id === private_room_id),
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        // Crag is now the sole remaining member and owner; when Crag leaves, room is deleted
        const room_before_crag_leaves = await fx.rebuttal.storage.getRoomByID(private_room_id);
        expect(room_before_crag_leaves).not.toBeNull();
        expect(room_before_crag_leaves?.owner).toBe(crag.id);

        await fx
            .connect_v1({
                email: crag.email,
                password: user_pass,
                device: test_devices.webapp,
            })
            .sendJson({
                type: 'leave_private_room',
                room_id: private_room_id,
                user_id: crag.id,
            })
            .waitForJson(
                (r) =>
                    r.type === 'update_rooms' &&
                    !r.room_list.some((item: v1_shared_room) => item.id === private_room_id),
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        const deleted_room = await fx.rebuttal.storage.getRoomByID(private_room_id);
        expect(deleted_room).toBeNull();
    });

    it('prevents leakage of private text messages, reacts, seen markers, and private voice joins to non-members', async () => {
        expect.hasAssertions();
        const private_text_id = uuidv4();
        const private_voice_id = uuidv4();

        await fx.rebuttal.storage.createRoom({
            id: private_text_id,
            name: 'Private Text',
            type: 'text',
            position: 1,
            owner: dabid.id,
            members: [dabid.id, crag.id],
        });
        await fx.rebuttal.storage.createRoom({
            id: private_voice_id,
            name: 'Private Voice',
            type: 'voice',
            position: 2,
            owner: dabid.id,
            members: [dabid.id, crag.id],
        });

        const outsider_received: any_stc_packet[] = [];
        const outsider_ws = fx.connect_v1({
            email: outsider.email,
            password: user_pass,
            device: test_devices.webapp,
        });
        await outsider_ws.exec(() => { });
        // Outsider tries to read history from private text room, receives empty messages
        await outsider_ws
            .sendJson({
                type: 'get_messages',
                room_id: private_text_id,
                segment: undefined,
            })
            .waitForJson(
                (r) => {
                    outsider_received.push(r);
                    return (
                        r.type === 'update_text' &&
                        r.room_id === private_text_id &&
                        r.messages.length === 0
                    );
                },
                { timeout: 1000 },
            );
        // Outsider tries to send a message to private text room, gets refused
        await outsider_ws
            .sendJson({
                type: 'message',
                req_id: 'leak-msg-1',
                room_id: private_text_id,
                message: {
                    text: 'intruder message',
                    tags: [],
                    url: [],
                    attachment: [],
                    reply: [],
                },
            })
            .waitForJson(
                (r) => {
                    outsider_received.push(r);
                    return (
                        r.type === 'message_receipt' &&
                        r.req_id === 'leak-msg-1' &&
                        r.ref === undefined
                    );
                },
                { timeout: 1000 },
            );

        await fx
            .connect_v1({
                email: dabid.email,
                password: user_pass,
                device: test_devices.desktop,
            })
            .sendJson({
                type: 'message',
                req_id: 'priv-msg-1',
                room_id: private_text_id,
                message: {
                    text: 'top secret',
                    tags: [],
                    url: [],
                    attachment: [],
                    reply: [],
                },
            })
            .waitForJson(
                (r) =>
                    r.type === 'message_receipt' &&
                    r.req_id === 'priv-msg-1' &&
                    r.ref?.idx === 0,
                { timeout: 1000 },
            )
            .sendJson({
                type: 'message_react',
                ref: { room_id: private_text_id, idx: 0 },
                reaction: '🔒',
            })
            .waitForJson(
                (r) =>
                    r.type === 'message_react' &&
                    r.ref.room_id === private_text_id &&
                    r.value[dabid.id] === '🔒',
                { timeout: 1000 },
            )
            .sendJson({
                type: 'seen',
                ref: { room_id: private_text_id, idx: 0 },
            })
            .waitForJson(
                (r) =>
                    r.type === 'update_seen' &&
                    r.user_id === dabid.id &&
                    r.ref.room_id === private_text_id &&
                    r.ref.idx === 0,
                { timeout: 1000 },
            )
            .sendJson({
                type: 'join_room',
                room_id: private_voice_id,
            })
            .waitForJson(
                (r) =>
                    r.type === 'voice_session_started' &&
                    r.room_id === private_voice_id,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        await outsider_ws
            .sendJson({ type: 'list_uploads' })
            .waitForJson(
                (r) => {
                    outsider_received.push(r);
                    return r.type === 'update_uploads';
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        for (const pkt of outsider_received) {
            if (pkt.type === 'send_message') {
                expect(pkt.message.ref.room_id).not.toBe(private_text_id);
            }
            if (pkt.type === 'update_text') {
                expect(pkt.messages).toHaveLength(0);
            }
            if (pkt.type === 'message_react') {
                expect(pkt.ref.room_id).not.toBe(private_text_id);
            }
            if (pkt.type === 'update_seen') {
                expect(pkt.ref.room_id).not.toBe(private_text_id);
            }
            if (pkt.type === 'join_room' || pkt.type === 'leave_room') {
                expect(pkt.room_id).not.toBe(private_voice_id);
            }
        }
    });
    it('hides update_seen from other users when public_seen is set to false', async () => {
        expect.hasAssertions();
        const public_room_id = fx.rooms.text.id;
        const crag_packets: any_stc_packet[] = [];
        const crag_ws = fx.connect_v1({
            email: crag.email,
            password: user_pass,
            device: test_devices.webapp,
        });
        await crag_ws.exec(() => { });
        await fx
            .connect_v1({
                email: dabid.email,
                password: user_pass,
                device: test_devices.desktop,
            })
            .sendJson({
                type: 'public_seen',
                value: false,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'update_users') {
                        return false;
                    }
                    const updated_dabid = r.user_list.find(
                        (u: v1_shared_user) => u.id === dabid.id,
                    );
                    return updated_dabid?.public_seen === false;
                },
                { timeout: 1000 },
            )
            .sendJson({
                type: 'message',
                req_id: 'pub-msg-1',
                room_id: public_room_id,
                message: {
                    text: 'hello public',
                    tags: [],
                    url: [],
                    attachment: [],
                    reply: [],
                },
            })
            .waitForJson(
                (r) =>
                    r.type === 'message_receipt' &&
                    r.req_id === 'pub-msg-1' &&
                    r.ref?.idx === 0,
                { timeout: 1000 },
            )
            .sendJson({
                type: 'seen',
                ref: { room_id: public_room_id, idx: 0 },
            })
            // Dabid still receives her own update_seen echo
            .waitForJson(
                (r) =>
                    r.type === 'update_seen' &&
                    r.user_id === dabid.id &&
                    r.ref.room_id === public_room_id &&
                    r.ref.idx === 0,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
        // Flush Crag's socket and assert Crag did NOT receive Dabid's update_seen
        await crag_ws
            .sendJson({ type: 'list_uploads' })
            .waitForJson(
                (r) => {
                    crag_packets.push(r);
                    return r.type === 'update_uploads';
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
        const leaked_seen = crag_packets.some(
            (pkt) => pkt.type === 'update_seen' && pkt.user_id === dabid.id,
        );
        expect(leaked_seen).toBe(false);
    });

    it('enforces createPrivateRoom permission and does not deduplicate named 2-person private rooms', async () => {
        expect.hasAssertions();
        const restricted_user: AccountStorage = {
            id: uuidv4(),
            name: 'restricted',
            email: 'restricted.private@example.com',
            password_hash: '',
            group: 'none',
        };
        await fx.rebuttal.storage.createAccount(restricted_user, user_pass);

        // User without createPrivateRoom receives warning + undefined room_id receipt
        await fx
            .connect_v1({
                email: restricted_user.email,
                password: user_pass,
                device: test_devices.webapp,
            })
            .sendJson({
                type: 'create_private_room',
                room_type: 'text',
                members: [crag.id],
                req_id: 'denied-dm',
            })
            .waitForJson(
                (r) => r.type === 'warning' && r.req_id === 'denied-dm',
                { timeout: 1000 },
            )
            .waitForJson(
                (r) =>
                    r.type === 'private_room_receipt' &&
                    r.req_id === 'denied-dm' &&
                    r.room_id === undefined,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        let unnamed_dm_id = '';
        let named_room_id = '';

        await fx
            .connect_v1({
                email: dabid.email,
                password: user_pass,
                device: test_devices.desktop,
            })
            .sendJson({
                type: 'create_private_room',
                room_type: 'text',
                members: [dabid.id, crag.id],
                req_id: 'unnamed-dm',
            })
            .waitForAllJson(
                [
                    (r) => {
                        if (r.type !== 'private_room_receipt' || r.req_id !== 'unnamed-dm' || !r.room_id) {
                            return false;
                        }
                        unnamed_dm_id = r.room_id;
                        return true;
                    },
                    (r) => {
                        if (r.type !== 'update_rooms') {
                            return false;
                        }
                        const rm = r.room_list.find(
                            (item: v1_shared_room) =>
                                item.owner === dabid.id &&
                                item.members.includes(dabid.id) &&
                                item.members.includes(crag.id),
                        );
                        if (!rm) {
                            return false;
                        }
                        // Calling user is not duplicated when explicitly passed in members
                        expect(rm.members.filter((id) => id === dabid.id)).toHaveLength(1);
                        return true;
                    },
                ],
                { timeout: 1000 },
            )
            .sendJson({
                type: 'create_private_room',
                room_type: 'text',
                room_name: 'Named Project Room',
                members: [crag.id],
                req_id: 'named-room',
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'private_room_receipt' || r.req_id !== 'named-room' || !r.room_id) {
                        return false;
                    }
                    named_room_id = r.room_id;
                    return true;
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        expect(named_room_id).not.toBe(unnamed_dm_id);
    });

    it('allows admin self-invite to read private history and rejects non-owner kicks', async () => {
        expect.hasAssertions();
        const private_room_id = uuidv4();
        await fx.rebuttal.storage.createRoom({
            id: private_room_id,
            name: 'Admin Audit Room',
            type: 'text',
            position: 1,
            owner: dabid.id,
            members: [dabid.id, crag.id],
        });
        await fx.rebuttal.storage.addNewMessage({
            ref: { room_id: private_room_id, idx: 0 },
            user_id: dabid.id,
            user_name: dabid.name,
            text: 'prior private message',
            tags: [],
            url: [],
            attachment: [],
            reply: [],
            reacts: {},
            type: null,
            img: '',
            created_at: Date.now(),
            edited_at: null,
        });


        // Non-owner Crag cannot kick owner Dabid
        await fx
            .connect_v1({
                email: crag.email,
                password: user_pass,
                device: test_devices.webapp,
            })
            .sendJson({
                type: 'leave_private_room',
                room_id: private_room_id,
                user_id: dabid.id,
            })
            .waitForJson(
                (r) => r.type === 'warning',
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        const unchanged_room = await fx.rebuttal.storage.getRoomByID(private_room_id);
        expect(unchanged_room?.members).toEqual([dabid.id, crag.id]);

        // Admin self-invites, triggering server join notice, and can now read message history
        await fx
            .connect_v1({ device: test_devices.desktop })
            .sendJson({
                type: 'invite_private_room',
                room_id: private_room_id,
                user_ids: [fx.admin_user.id],
            })
            .waitForJson(
                (r) =>
                    r.type === 'send_message' &&
                    r.message.ref.room_id === private_room_id &&
                    r.message.user_id === null &&
                    r.message.text.includes(fx.admin_user.name),
                { timeout: 1000 },
            )
            .sendJson({
                type: 'get_messages',
                room_id: private_room_id,
                segment: undefined,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'update_text' || r.room_id !== private_room_id) {
                        return false;
                    }
                    expect(r.messages.some((m) => m.text === 'prior private message')).toBe(true);
                    return true;
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('filters private seen markers and private_seen=false markers on login replay, and isolates private voice disconnect', async () => {
        expect.hasAssertions();
        const private_text_id = uuidv4();
        const private_voice_id = uuidv4();

        await fx.rebuttal.storage.createRoom({
            id: private_text_id,
            name: 'Replay Private Text',
            type: 'text',
            position: 1,
            owner: dabid.id,
            members: [dabid.id, crag.id],
        });
        await fx.rebuttal.storage.createRoom({
            id: private_voice_id,
            name: 'Replay Private Voice',
            type: 'voice',
            position: 2,
            owner: dabid.id,
            members: [dabid.id, crag.id],
        });
        await fx.rebuttal.storage.setSeenMarker(dabid.id, fx.rooms.text.id, 0);
        await fx.rebuttal.storage.setSeenMarker(dabid.id, private_text_id, 0);
        const crag_acc = await fx.rebuttal.storage.getAccountByID(crag.id);
        if (crag_acc) {
            crag_acc.public_seen = false;
            await fx.rebuttal.storage.updateAccount(crag_acc);
        }
        await fx.rebuttal.storage.setSeenMarker(crag.id, fx.rooms.text.id, 0);

        // Outsider logs in fresh: must not receive Dabid's private room seen or Crag's private public_seen=false marker
        const login_packets: any_stc_packet[] = [];
        const outsider_ws = fx.connect_v1({
            email: outsider.email,
            password: user_pass,
            device: test_devices.webapp,
        });

        // Forcibly flush outsiders connection
        await outsider_ws.exec(() => { });

        // Dabid joins private voice room and abruptly disconnects; outsider must not receive leave_room
        await fx
            .connect_v1({
                email: dabid.email,
                password: user_pass,
                device: test_devices.desktop,
            })
            .sendJson({
                type: 'join_room',
                room_id: private_voice_id,
            })
            .waitForJson(
                (r) => r.type === 'voice_session_started' && r.room_id === private_voice_id,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        await outsider_ws
            .sendJson({ type: 'list_uploads' })
            .waitForJson(
                (r) => {
                    login_packets.push(r);
                    return r.type === 'update_uploads';
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        expect(login_packets.some((p) => p.type === 'update_uploads')).toBe(true);
        for (const pkt of login_packets) {
            if (pkt.type === 'update_seen') {
                expect(pkt.ref.room_id).not.toBe(private_text_id);
                expect(pkt.user_id).not.toBe(crag.id);
            }
            if (pkt.type === 'leave_room' || pkt.type === 'join_room') {
                expect(pkt.room_id).not.toBe(private_voice_id);
            }
        }
    });
});
