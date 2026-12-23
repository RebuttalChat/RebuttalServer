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

iconv_lite.encodingExists('foo');

describe('protocol v1 public seen & message reacts', () => {
    let fx!: test_fixture;
    let dabid!: AccountStorage;
    let crag!: AccountStorage;
    const user_pass = 'SeenReactTestPass123!';

    beforeEach(async () => {
        fx = await create_test_fixture({ seed_messages: true });

        dabid = {
            id: uuidv4(),
            name: 'dabid',
            email: 'dabid.seen@example.com',
            password_hash: '',
            group: 'user',
        };
        crag = {
            id: uuidv4(),
            name: 'crag',
            email: 'crag.seen@example.com',
            password_hash: '',
            group: 'user',
        };

        await fx.rebuttal.storage.createAccount(dabid, user_pass);
        await fx.rebuttal.storage.createAccount(crag, user_pass);
    });

    afterEach(async () => {
        await fx.teardown();
    });

    it('adds, updates, and removes message reactions across users and persists them in history', async () => {
        expect.hasAssertions();
        const room_id = fx.rooms.prefilled.id;
        const target_ref = { room_id, idx: 0 };

        const crag_ws = fx.connect_v1({
            email: crag.email,
            password: user_pass,
            device: test_devices.webapp,
        });
        await crag_ws.exec(() => { });

        // Test updating reacts
        await fx
            .connect_v1({
                email: dabid.email,
                password: user_pass,
                device: test_devices.desktop,
            })
            .sendJson({
                type: 'message_react',
                ref: target_ref,
                reaction: '👍',
            })
            .waitForJson(
                (r) =>
                    r.type === 'message_react' &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 0 &&
                    r.value[dabid.id] === '👍',
                { timeout: 1000 },
            )
            .sendJson({
                type: 'message_react',
                ref: target_ref,
                reaction: '🔥',
            })
            .waitForJson(
                (r) =>
                    r.type === 'message_react' &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 0 &&
                    r.value[dabid.id] === '🔥',
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        // Test removing
        await crag_ws
            .waitForJson(
                (r) =>
                    r.type === 'message_react' &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 0 &&
                    r.value[dabid.id] === '🔥',
                { timeout: 1000 },
            )
            .sendJson({
                type: 'message_react',
                ref: target_ref,
                reaction: '❤️',
            })
            .waitForJson(
                (r) =>
                    r.type === 'message_react' &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 0 &&
                    r.value[dabid.id] === '🔥' &&
                    r.value[crag.id] === '❤️',
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        // Another remove and sanity check
        await fx
            .connect_v1({
                email: dabid.email,
                password: user_pass,
                device: test_devices.desktop,
            })
            .sendJson({
                type: 'message_react',
                ref: target_ref,
                reaction: '',
            })
            .waitForJson(
                (r) =>
                    r.type === 'message_react' &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 0 &&
                    !(dabid.id in r.value) &&
                    r.value[crag.id] === '❤️',
                { timeout: 1000 },
            )
            .sendJson({
                type: 'get_messages',
                room_id,
                segment: 0,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'update_text' || r.room_id !== room_id) {
                        return false;
                    }
                    expect(r.messages[0].reacts).toEqual({ [crag.id]: '❤️' });
                    return true;
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('rejects reactions containing more than one grapheme cluster and handles composite emoji graphemes', async () => {
        expect.assertions(0);
        const room_id = fx.rooms.prefilled.id;

        const target_ref = { room_id, idx: 1 };

        await fx
            .connect_v1({
                email: dabid.email,
                password: user_pass,
                device: test_devices.desktop,
            })
            // Multi-grapheme string must be rejected with warning
            .sendJson({
                type: 'message_react',
                ref: target_ref,
                reaction: 'ab',
            })
            .waitForJson(
                (r) => r.type === 'warning',
                { timeout: 1000 },
            )
            .sendJson({
                type: 'message_react',
                ref: target_ref,
                reaction: '👨‍👩‍👧‍👦',
            })
            .waitForJson(
                (r) =>
                    r.type === 'message_react' &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 1 &&
                    r.value[dabid.id] === '👨‍👩‍👧‍👦',
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('broadcasts public seen markers, ignores backward seen indices, and replays latest seen on login', async () => {
        expect.hasAssertions();
        const room_id = fx.rooms.prefilled.id;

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
            // Advance seen to idx 10
            .sendJson({
                type: 'seen',
                ref: { room_id, idx: 10 },
            })
            .waitForJson(
                (r) =>
                    r.type === 'update_seen' &&
                    r.user_id === dabid.id &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 10,
                { timeout: 1000 },
            )
            // Out-of-order
            .sendJson({
                type: 'seen',
                ref: { room_id, idx: 4 },
            })
            // Advance further to idx 25
            .sendJson({
                type: 'seen',
                ref: { room_id, idx: 25 },
            })
            .waitForJson(
                (r) =>
                    r.type === 'update_seen' &&
                    r.user_id === dabid.id &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 25,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        // Crag receives Dabid's seen updates in real time
        await crag_ws
            .waitForJson(
                (r) =>
                    r.type === 'update_seen' &&
                    r.user_id === dabid.id &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 25,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        // A freshly connecting user receives Dabid's latest seen marker (idx 25) on switch_protocol
        const outsider_packets: any_stc_packet[] = [];
        await fx
            .connect_v1({
                email: fx.admin_user.email,
                password: fx.admin_password,
                device: test_devices.webapp,
                wait_for_ready: false,
            })
            .waitForJson(
                (r) => {
                    outsider_packets.push(r);
                    return (
                        r.type === 'update_seen' &&
                        r.user_id === dabid.id &&
                        r.ref.room_id === room_id &&
                        r.ref.idx === 25
                    );
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        const dabid_markers = outsider_packets.filter(
            (p) => p.type === 'update_seen' && p.user_id === dabid.id && p.ref.room_id === room_id,
        );
        expect(dabid_markers).toHaveLength(1);
    });

    it('shares a users own seen progress across two connected devices (both public_seen=true and public_seen=false)', async () => {
        expect.assertions(0);
        const room_id = fx.rooms.prefilled.id;

        // Dabid connects on Device 1 (desktop) and Device 2 (webapp) simultaneously
        const dabid_device_2 = fx.connect_v1({
            email: dabid.email,
            password: user_pass,
            conn_id: uuidv4(),
            device: test_devices.webapp,
        });
        await dabid_device_2.exec(() => { });
        // Device 1 marks idx 12 as seen -> Device 2 receives update_seen for Dabid
        await fx
            .connect_v1({
                email: dabid.email,
                password: user_pass,
                conn_id: uuidv4(),
                device: test_devices.desktop,
            })
            .sendJson({
                type: 'seen',
                ref: { room_id, idx: 12 },
            })
            .waitForJson(
                (r) =>
                    r.type === 'update_seen' &&
                    r.user_id === dabid.id &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 12,
                { timeout: 1000 },
            )
            // Now Dabid disables public_seen and marks idx 30 as seen on Device 1
            .sendJson({
                type: 'public_seen',
                value: false,
            })
            .waitForJson(
                (r) => r.type === 'update_users',
                { timeout: 1000 },
            )
            .sendJson({
                type: 'seen',
                ref: { room_id, idx: 30 },
            })
            .waitForJson(
                (r) =>
                    r.type === 'update_seen' &&
                    r.user_id === dabid.id &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 30,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
        // Device 2 must receive both idx 12 and idx 30 (since sendToID delivers to all of Dabid's devices)
        await dabid_device_2
            .waitForJson(
                (r) =>
                    r.type === 'update_seen' &&
                    r.user_id === dabid.id &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 12,
                { timeout: 1000 },
            )
            .waitForJson(
                (r) =>
                    r.type === 'update_seen' &&
                    r.user_id === dabid.id &&
                    r.ref.room_id === room_id &&
                    r.ref.idx === 30,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });
});