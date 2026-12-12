import {
    connect_test_ws,
    create_test_fixture,
    test_devices,
    type test_fixture,
} from './../typed_server.ts';
import iconv_lite from 'iconv-lite';
import { type v1_shared_room } from '../../protocol/iface/v1/shared.iface.ts';
import { expect } from '@jest/globals';
import { v4 as uuidv4 } from 'uuid';

iconv_lite.encodingExists('foo');
describe('protocol v1 voice', () => {
    let fx!: test_fixture;
    let rebuttal!: test_fixture['rebuttal'];
    const device1 = test_devices.desktop;
    const device2 = test_devices.webapp;
    let admin_password = '';
    let room_voice!: test_fixture['rooms']['voice'];

    beforeEach(async () => {
        fx = await create_test_fixture();
        rebuttal = fx.rebuttal;
        admin_password = fx.admin_password;
        room_voice = fx.rooms.voice;
    });

    afterEach(async () => {
        await fx.teardown();
    });

    it('routes peer_video only to the target voice-room Peer of a multi-logged-in user', async () => {
        expect.hasAssertions();

        const peer_user = {
            id: uuidv4(),
            name: 'peer_voice_user',
            email: `peer.${uuidv4()}@example.com`,
            password_hash: '',
            group: 'admin',
        };
        await rebuttal.storage.createAccount(peer_user, admin_password);

        let sender_peer_id = '';
        let target_voice_peer_id = '';
        let target_idle_peer_id = '';

        let resolve_ready!: () => void;
        const ready = new Promise<void>((res) => {
            resolve_ready = res;
        });

        const sender_session = connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => {
                if (r.type === 'login' && r.success) {
                    sender_peer_id = r.peer_id;
                    return true;
                }
                return false;
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === sender_peer_id &&
                        r.room_id === room_voice.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice.id,
                ],
                { timeout: 300 },
            )
            .sendJson({
                type: 'peer_device_state',
                webcam: false,
                audio: true,
                livestream: null,
                talking: false,
            });

        const target_voice_session = connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: peer_user.email,
                password: admin_password,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => {
                if (r.type === 'login' && r.success) {
                    target_voice_peer_id = r.peer_id;
                    return true;
                }
                return false;
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === target_voice_peer_id &&
                        r.room_id === room_voice.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice.id,
                ],
                { timeout: 300 },
            )
            .sendJson({
                type: 'peer_device_state',
                webcam: false,
                audio: true,
                livestream: null,
                talking: false,
            });

        const target_idle_session = connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: peer_user.email,
                password: admin_password,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device2,
            })
            .waitForJson((r) => {
                if (r.type === 'login' && r.success) {
                    target_idle_peer_id = r.peer_id;
                    return true;
                }
                return false;
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 })
            .exec(() => {
                expect(target_idle_peer_id).toBeTruthy();
                expect(target_idle_peer_id).not.toBe(target_voice_peer_id);
                resolve_ready();
            });

        await Promise.all([
            sender_session
                .exec(async () => {
                    await ready;
                })
                .sendJson(() => ({
                    type: 'peer_video',
                    to: target_voice_peer_id,
                    payload: { renegotiate: 'main' },
                }))
                .sendJson(() => ({
                    type: 'peer_video',
                    to: target_voice_peer_id,
                    payload: 'stream_on',
                }))
                .sendJson(() => ({
                    type: 'peer_video',
                    to: target_idle_peer_id,
                    payload: { renegotiate: 'main' },
                }))
                .waitForJson(
                    (r) =>
                        r.type === 'leave_room' &&
                        r.peer_id === target_voice_peer_id,
                    { timeout: 1000 },
                )
                .sendJson({ type: 'leave_room' })
                .waitForAllJson(
                    [
                        (r) =>
                            r.type === 'leave_room' &&
                            r.peer_id === sender_peer_id &&
                            r.room_id === room_voice.id,
                        (r) =>
                            r.type === 'voice_session_ended' &&
                            r.room_id === room_voice.id,
                    ],
                    { timeout: 300 },
                )
                .close()
                .expectClosed(),
            target_voice_session
                .waitForAllJson(
                    [
                        (r) =>
                            r.type === 'peer_video' &&
                            r.from === sender_peer_id &&
                            r.to === target_voice_peer_id &&
                            typeof r.payload === 'object' &&
                            r.payload != null &&
                            'renegotiate' in r.payload &&
                            r.payload.renegotiate === 'main',
                        (r) =>
                            r.type === 'peer_video' &&
                            r.from === sender_peer_id &&
                            r.to === target_voice_peer_id &&
                            r.payload === 'stream_on',
                    ],
                    { timeout: 300 },
                )
                .sendJson({ type: 'leave_room' })
                .waitForAllJson(
                    [
                        (r) =>
                            r.type === 'leave_room' &&
                            r.peer_id === target_voice_peer_id &&
                            r.room_id === room_voice.id,
                        (r) =>
                            r.type === 'voice_session_ended' &&
                            r.room_id === room_voice.id,
                    ],
                    { timeout: 300 },
                )
                .close()
                .expectClosed(),
            target_idle_session
                .expectNoJson(
                    (r) =>
                        r.type === 'peer_video' ||
                        r.type === 'peer_device_state',
                    { timeout: 150 },
                )
                .waitForJson(
                    (r) =>
                        r.type === 'leave_room' &&
                        r.peer_id === target_voice_peer_id,
                    { timeout: 1000 },
                )
                .close()
                .expectClosed(),
        ]);
    });
    it('allows two connections of the same user in the same voice room and routes peer_video and peer_device_state strictly by peer_id', async () => {
        expect.hasAssertions();

        const bob_user = {
            id: uuidv4(),
            name: 'bob_same_room_peer',
            email: `bob.${uuidv4()}@example.com`,
            password_hash: '',
            group: 'admin',
        };
        await rebuttal.storage.createAccount(bob_user, admin_password);

        let alice_peer1 = '';
        let alice_peer2 = '';
        let bob_peer = '';

        let resolve_all_joined!: () => void;
        const all_joined = new Promise<void>((res) => {
            resolve_all_joined = res;
        });

        let resolve_verified!: () => void;
        const verified = new Promise<void>((res) => {
            resolve_verified = res;
        });

        const ws_alice_1 = connect_test_ws(rebuttal.server)
            .expectJson(
                (r) => r.type === 'connect' && r.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => {
                if (r.type === 'login' && r.success) {
                    alice_peer1 = r.peer_id;
                    return true;
                }
                return false;
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === alice_peer1 &&
                        r.room_id === room_voice.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice.id,
                ],
                { timeout: 1000 },
            );

        const ws_alice_2 = connect_test_ws(rebuttal.server)
            .expectJson(
                (r) => r.type === 'connect' && r.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device2,
            })
            .waitForJson((r) => {
                if (r.type === 'login' && r.success) {
                    alice_peer2 = r.peer_id;
                    return true;
                }
                return false;
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === alice_peer2 &&
                        r.room_id === room_voice.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice.id,
                ],
                { timeout: 1000 },
            );

        const ws_bob = connect_test_ws(rebuttal.server)
            .expectJson(
                (r) => r.type === 'connect' && r.protocols.includes('v1'),
            )
            .sendJson({
                type: 'login',
                email: bob_user.email,
                password: admin_password,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => {
                if (r.type === 'login' && r.success) {
                    bob_peer = r.peer_id;
                    return true;
                }
                return false;
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === bob_peer &&
                        r.room_id === room_voice.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice.id,
                    (r) =>
                        r.type === 'update_rooms' &&
                        r.room_list.some(
                            (rm: v1_shared_room) =>
                                rm.id === room_voice.id &&
                                rm.peers.includes(alice_peer1) &&
                                rm.peers.includes(alice_peer2) &&
                                rm.peers.includes(bob_peer),
                        ),
                ],
                { timeout: 1000 },
            )
            .exec(() => {
                expect(alice_peer1).not.toBe(alice_peer2);
                resolve_all_joined();
            });

        await Promise.all([
            ws_alice_1
                .exec(async () => {
                    await all_joined;
                })
                .sendJson({
                    type: 'peer_device_state',
                    webcam: true,
                    audio: true,
                    livestream: null,
                    talking: true,
                })
                .waitForJson(
                    (r) =>
                        r.type === 'peer_video' &&
                        r.from === bob_peer &&
                        r.to === alice_peer1 &&
                        typeof r.payload === 'object' &&
                        r.payload != null &&
                        'sdp' in r.payload &&
                        r.payload.sdp === 'for-alice-1',
                    { timeout: 1000 },
                )
                .expectNoJson(
                    (r) =>
                        r.type === 'voice_session_ended' ||
                        (r.type === 'peer_video' && r.to === alice_peer2) ||
                        (r.type === 'peer_device_state' &&
                            r.peer_id === alice_peer1),
                    { timeout: 120 },
                )
                .exec(async () => {
                    await verified;
                })
                .sendJson({ type: 'leave_room' })
                .waitForAllJson(
                    [
                        (r) =>
                            r.type === 'leave_room' &&
                            r.peer_id === alice_peer1 &&
                            r.room_id === room_voice.id,
                        (r) =>
                            r.type === 'voice_session_ended' &&
                            r.room_id === room_voice.id,
                    ],
                    { timeout: 1000 },
                )
                .close()
                .expectClosed(),

            ws_alice_2
                .exec(async () => {
                    await all_joined;
                })
                .waitForAllJson(
                    [
                        (r) =>
                            r.type === 'peer_video' &&
                            r.from === bob_peer &&
                            r.to === alice_peer2 &&
                            typeof r.payload === 'object' &&
                            r.payload != null &&
                            'sdp' in r.payload &&
                            r.payload.sdp === 'for-alice-2',
                        (r) =>
                            r.type === 'peer_device_state' &&
                            r.peer_id === alice_peer1 &&
                            r.webcam === true &&
                            r.talking === true,
                    ],
                    { timeout: 1000 },
                )
                .expectNoJson(
                    (r) =>
                        r.type === 'voice_session_ended' ||
                        (r.type === 'peer_video' && r.to === alice_peer1),
                    { timeout: 120 },
                )
                .exec(async () => {
                    await verified;
                })
                .sendJson({ type: 'leave_room' })
                .waitForAllJson(
                    [
                        (r) =>
                            r.type === 'leave_room' &&
                            r.peer_id === alice_peer2 &&
                            r.room_id === room_voice.id,
                        (r) =>
                            r.type === 'voice_session_ended' &&
                            r.room_id === room_voice.id,
                    ],
                    { timeout: 1000 },
                )
                .close()
                .expectClosed(),

            ws_bob
                .exec(async () => {
                    await all_joined;
                })
                .sendJson(() => ({
                    type: 'peer_video',
                    to: alice_peer1,
                    payload: { type: 'offer', sdp: 'for-alice-1' },
                }))
                .sendJson(() => ({
                    type: 'peer_video',
                    to: alice_peer2,
                    payload: { type: 'offer', sdp: 'for-alice-2' },
                }))
                .waitForJson(
                    (r) =>
                        r.type === 'peer_device_state' &&
                        r.peer_id === alice_peer1 &&
                        r.webcam === true &&
                        r.talking === true,
                    { timeout: 1000 },
                )
                .exec(() => {
                    resolve_verified();
                })
                .sendJson({ type: 'leave_room' })
                .waitForAllJson(
                    [
                        (r) =>
                            r.type === 'leave_room' &&
                            r.peer_id === bob_peer &&
                            r.room_id === room_voice.id,
                        (r) =>
                            r.type === 'voice_session_ended' &&
                            r.room_id === room_voice.id,
                    ],
                    { timeout: 1000 },
                )
                .close()
                .expectClosed(),
        ]);
    });
    it('allows users to join different voice rooms on separate connections and isolates peer_device_state and peer_video across rooms', async () => {
        expect.hasAssertions();

        const room_voice_1 = room_voice;
        const room_voice_2 = {
            id: uuidv4(),
            name: 'voiceroom_four_client_2',
            type: 'voice' as const,
            position: 6,
        };
        const bob_user = {
            id: uuidv4(),
            name: 'bob_dual_room',
            email: `bob.${uuidv4()}@example.com`,
            password_hash: '',
            group: 'admin',
        };
        await rebuttal.storage.createRoom(room_voice_2);
        await rebuttal.storage.createAccount(bob_user, admin_password);

        let alice_r1_peer = '';
        let alice_r2_peer = '';
        let bob_r1_peer = '';
        let bob_r2_peer = '';

        let resolve_all_in_rooms!: () => void;
        const all_in_rooms = new Promise<void>((res) => {
            resolve_all_in_rooms = res;
        });

        let resolve_room1_sent!: () => void;
        const room1_sent = new Promise<void>((res) => {
            resolve_room1_sent = res;
        });

        let resolve_room2_sent!: () => void;
        const room2_sent = new Promise<void>((res) => {
            resolve_room2_sent = res;
        });

        let resolve_verified!: () => void;
        const verified = new Promise<void>((res) => {
            resolve_verified = res;
        });

        const alice_r1 = fx
            .connect_v1({
                device: device1,
                on_login: (r) => {
                    alice_r1_peer = r.peer_id;
                },
            })
            .sendJson({ type: 'join_room', room_id: room_voice_1.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === alice_r1_peer &&
                        r.room_id === room_voice_1.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice_1.id,
                ],
                { timeout: 1000 },
            );

        const alice_r2 = fx
            .connect_v1({
                device: device2,
                on_login: (r) => {
                    alice_r2_peer = r.peer_id;
                },
            })
            .sendJson({ type: 'join_room', room_id: room_voice_2.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === alice_r2_peer &&
                        r.room_id === room_voice_2.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice_2.id,
                ],
                { timeout: 1000 },
            );

        const bob_r1 = fx
            .connect_v1({
                email: bob_user.email,
                device: device1,
                on_login: (r) => {
                    bob_r1_peer = r.peer_id;
                },
            })
            .sendJson({ type: 'join_room', room_id: room_voice_1.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === bob_r1_peer &&
                        r.room_id === room_voice_1.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice_1.id,
                ],
                { timeout: 1000 },
            );

        const bob_r2 = fx
            .connect_v1({
                email: bob_user.email,
                device: device2,
                on_login: (r) => {
                    bob_r2_peer = r.peer_id;
                },
            })
            .sendJson({ type: 'join_room', room_id: room_voice_2.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === bob_r2_peer &&
                        r.room_id === room_voice_2.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice_2.id,
                    (r) => {
                        if (r.type !== 'update_rooms') {
                            return false;
                        }
                        const r1 = r.room_list.find(
                            (rm: v1_shared_room) => rm.id === room_voice_1.id,
                        );
                        const r2 = r.room_list.find(
                            (rm: v1_shared_room) => rm.id === room_voice_2.id,
                        );
                        return Boolean(
                            r1?.peers.includes(alice_r1_peer) &&
                            r1?.peers.includes(bob_r1_peer) &&
                            r2?.peers.includes(alice_r2_peer) &&
                            r2?.peers.includes(bob_r2_peer),
                        );
                    },
                ],
                { timeout: 1000 },
            )
            .exec(() => {
                expect(
                    new Set([
                        alice_r1_peer,
                        alice_r2_peer,
                        bob_r1_peer,
                        bob_r2_peer,
                    ]).size,
                ).toBe(4);
                resolve_all_in_rooms();
            });

        await Promise.all([
            alice_r1
                .exec(async () => {
                    await all_in_rooms;
                })
                .sendJson({
                    type: 'peer_device_state',
                    webcam: true,
                    audio: true,
                    livestream: 'Room 1 Stream',
                    talking: true,
                })
                .sendJson(() => ({
                    type: 'peer_video',
                    to: bob_r1_peer,
                    payload: { type: 'offer', sdp: 'room1-offer' },
                }))
                // Cross-room peer_video from Room 1 to Bob's Room 2 peer must be dropped
                .sendJson(() => ({
                    type: 'peer_video',
                    to: bob_r2_peer,
                    payload: { type: 'offer', sdp: 'cross-room-1-to-2' },
                }))
                .exec(() => {
                    resolve_room1_sent();
                })
                .waitForJson(
                    (r) =>
                        r.type === 'peer_video' &&
                        r.from === bob_r1_peer &&
                        r.to === alice_r1_peer &&
                        r.payload === 'stream_on',
                    { timeout: 1000 },
                )
                .expectNoJson(
                    (r) =>
                        r.type === 'voice_session_ended' ||
                        (r.type === 'peer_video' && r.payload === 'stream_off') ||
                        (r.type === 'peer_device_state' &&
                            r.peer_id === bob_r2_peer),
                    { timeout: 100 },
                )
                .exec(async () => {
                    await verified;
                })
                .sendJson({ type: 'leave_room' })
                .waitForAllJson(
                    [
                        (r) =>
                            r.type === 'leave_room' &&
                            r.peer_id === alice_r1_peer &&
                            r.room_id === room_voice_1.id,
                        (r) =>
                            r.type === 'voice_session_ended' &&
                            r.room_id === room_voice_1.id,
                    ],
                    { timeout: 1000 },
                )
                .close()
                .expectClosed(),

            alice_r2
                .exec(async () => {
                    await room1_sent;
                })
                .sendJson({
                    type: 'peer_device_state',
                    webcam: false,
                    audio: true,
                    livestream: 'Room 2 Stream',
                    talking: false,
                })
                .sendJson(() => ({
                    type: 'peer_video',
                    to: bob_r2_peer,
                    payload: { type: 'offer', sdp: 'room2-offer' },
                }))
                .exec(() => {
                    resolve_room2_sent();
                })
                .waitForAllJson(
                    [
                        (r) =>
                            r.type === 'peer_device_state' &&
                            r.peer_id === bob_r2_peer &&
                            r.talking === true,
                        (r) =>
                            r.type === 'peer_video' &&
                            r.from === bob_r2_peer &&
                            r.to === alice_r2_peer &&
                            r.payload === 'stream_off',
                    ],
                    { timeout: 1000 },
                )
                .expectNoJson(
                    (r) =>
                        r.type === 'voice_session_ended' ||
                        (r.type === 'peer_video' && r.payload === 'stream_on') ||
                        (r.type === 'peer_device_state' &&
                            r.peer_id === alice_r1_peer),
                    { timeout: 100 },
                )
                .exec(async () => {
                    await verified;
                })
                .sendJson({ type: 'leave_room' })
                .waitForAllJson(
                    [
                        (r) =>
                            r.type === 'leave_room' &&
                            r.peer_id === alice_r2_peer &&
                            r.room_id === room_voice_2.id,
                        (r) =>
                            r.type === 'voice_session_ended' &&
                            r.room_id === room_voice_2.id,
                    ],
                    { timeout: 1000 },
                )
                .close()
                .expectClosed(),
            bob_r1
                .exec(async () => {
                    await room2_sent;
                })
                .sendJson(() => ({
                    type: 'peer_video',
                    to: alice_r1_peer,
                    payload: 'stream_on',
                }))
                .waitForAllJson(
                    [
                        (r) =>
                            r.type === 'peer_device_state' &&
                            r.peer_id === alice_r1_peer &&
                            r.webcam === true &&
                            r.audio === true &&
                            r.livestream === 'Room 1 Stream' &&
                            r.talking === true,
                        (r) =>
                            r.type === 'peer_video' &&
                            r.from === alice_r1_peer &&
                            r.to === bob_r1_peer &&
                            typeof r.payload === 'object' &&
                            r.payload != null &&
                            'sdp' in r.payload &&
                            r.payload.sdp === 'room1-offer',
                    ],
                    { timeout: 1000 },
                )
                .expectNoJson(
                    (r) =>
                        (r.type === 'peer_device_state' &&
                            r.peer_id === alice_r2_peer) ||
                        (r.type === 'peer_video' &&
                            r.from === alice_r2_peer),
                    { timeout: 100 },
                )
                .exec(() => {
                    resolve_verified();
                })
                .sendJson({ type: 'leave_room' })
                .close()
                .expectClosed(),
            bob_r2
                .exec(async () => {
                    await room2_sent;
                })
                .sendJson({
                    type: 'peer_device_state',
                    webcam: false,
                    audio: true,
                    livestream: null,
                    talking: true,
                })
                .sendJson(() => ({
                    type: 'peer_video',
                    to: alice_r2_peer,
                    payload: 'stream_off',
                }))
                .waitForAllJson(
                    [
                        (r) =>
                            r.type === 'peer_device_state' &&
                            r.peer_id === alice_r2_peer &&
                            r.livestream === 'Room 2 Stream',
                        (r) =>
                            r.type === 'peer_video' &&
                            r.from === alice_r2_peer &&
                            r.to === bob_r2_peer &&
                            typeof r.payload === 'object' &&
                            r.payload != null &&
                            'sdp' in r.payload &&
                            r.payload.sdp === 'room2-offer',
                    ],
                    { timeout: 1000 },
                )
                .expectNoJson(
                    (r) =>
                        (r.type === 'peer_device_state' &&
                            r.peer_id === alice_r1_peer) ||
                        (r.type === 'peer_video' &&
                            (r.from === alice_r1_peer ||
                                (typeof r.payload === 'object' &&
                                    r.payload != null &&
                                    'sdp' in r.payload &&
                                    r.payload.sdp === 'cross-room-1-to-2'))),
                    { timeout: 100 },
                )
                .exec(() => {
                    resolve_verified();
                })
                .sendJson({ type: 'leave_room' })
                .close()
                .expectClosed(),
        ]);
    });

    it('relays peer_device_state talking only to other participants in the same voice room', async () => {
        expect.assertions(0);

        const listener_user = {
            id: uuidv4(),
            name: 'listener_user',
            email: 'listener.' + uuidv4() + '@example.com',
            password_hash: '',
            group: 'admin',
        };
        const bystander_user = {
            id: uuidv4(),
            name: 'bystander_user',
            email: 'bystander.' + uuidv4() + '@example.com',
            password_hash: '',
            group: 'admin',
        };
        await rebuttal.storage.createAccount(listener_user, admin_password);
        await rebuttal.storage.createAccount(bystander_user, admin_password);

        let speaker_peer_id = '';
        let listener_peer_id = '';

        let resolve_joined!: () => void;
        const all_joined = new Promise<void>((res) => {
            resolve_joined = res;
        });

        const speaker = connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect' && r.protocols.includes('v1'))
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => {
                if (r.type === 'login' && r.success) {
                    speaker_peer_id = r.peer_id;
                    return true;
                }
                return false;
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForAllJson(
                [
                    (r) => r.type === 'join_room' && r.peer_id === speaker_peer_id,
                    (r) => r.type === 'voice_session_started' && r.room_id === room_voice.id,
                ],
                { timeout: 1000 },
            )
            .sendJson({
                type: 'peer_device_state',
                webcam: false,
                audio: true,
                livestream: null,
                talking: false,
            });

        const listener = connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect' && r.protocols.includes('v1'))
            .sendJson({
                type: 'login',
                email: listener_user.email,
                password: admin_password,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => {
                if (r.type === 'login' && r.success) {
                    listener_peer_id = r.peer_id;
                    return true;
                }
                return false;
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForAllJson(
                [
                    (r) => r.type === 'join_room' && r.peer_id === listener_peer_id,
                    (r) => r.type === 'voice_session_started' && r.room_id === room_voice.id,
                ],
                { timeout: 1000 },
            )
            .sendJson({
                type: 'peer_device_state',
                webcam: false,
                audio: true,
                livestream: null,
                talking: false,
            })
            .exec(() => {
                resolve_joined();
            });

        const bystander = connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect' && r.protocols.includes('v1'))
            .sendJson({
                type: 'login',
                email: bystander_user.email,
                password: admin_password,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => r.type === 'update_rooms', { timeout: 1000 });

        await Promise.all([
            speaker
                .exec(async () => {
                    await all_joined;
                })
                .sendJson({ type: 'peer_device_state', talking: true })
                .sendJson({ type: 'peer_device_state', talking: false })
                .expectNoJson(
                    (r) => r.type === 'peer_device_state' && r.peer_id === speaker_peer_id,
                    { timeout: 100 },
                )
                .close()
                .expectClosed(),
            listener
                .waitForJson(
                    (r) =>
                        r.type === 'peer_device_state' &&
                        r.peer_id === speaker_peer_id &&
                        r.talking === true,
                    { timeout: 1000 },
                )
                .waitForJson(
                    (r) =>
                        r.type === 'peer_device_state' &&
                        r.peer_id === speaker_peer_id &&
                        r.talking === false,
                    { timeout: 1000 },
                )
                .close()
                .expectClosed(),
            bystander
                .expectNoJson((r) => r.type === 'peer_device_state', { timeout: 150 })
                .close()
                .expectClosed(),
        ]);
    });
    it('sends cached peer_device_state to a newly joined voice room Peer (and not before joining)', async () => {
        expect.hasAssertions();

        const late_user = {
            id: uuidv4(),
            name: 'late_joiner',
            email: `late.${uuidv4()}@example.com`,
            password_hash: '',
            group: 'admin',
        };
        await rebuttal.storage.createAccount(late_user, admin_password);

        let host_peer_id = '';
        let late_peer_id = '';

        let resolve_host_ready!: () => void;
        const host_ready = new Promise<void>((res) => {
            resolve_host_ready = res;
        });

        let resolve_late_verified!: () => void;
        const late_verified = new Promise<void>((res) => {
            resolve_late_verified = res;
        });

        const host = fx
            .connect_v1({
                device: device1,
                on_login: (r) => {
                    host_peer_id = r.peer_id;
                },
            })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === host_peer_id &&
                        r.room_id === room_voice.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice.id,
                ],
                { timeout: 1000 },
            )
            .sendJson({
                type: 'peer_device_state',
                webcam: true,
                audio: false,
                livestream: 'Late Joiner Stream',
                talking: true,
            })
            .exec(() => {
                expect(host_peer_id).toBeTruthy();
                resolve_host_ready();
            });

        const late_joiner = fx
            .connect_v1({
                email: late_user.email,
                device: device1,
                on_login: (r) => {
                    late_peer_id = r.peer_id;
                },
            })
            // Before joining the voice room, the new v1 client must NOT receive voice-room peer_device_state
            .expectNoJson(
                (r) =>
                    r.type === 'peer_device_state' &&
                    r.peer_id === host_peer_id,
                { timeout: 100 },
            )
            .exec(async () => {
                await host_ready;
            })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === late_peer_id &&
                        r.room_id === room_voice.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice.id,
                    (r) =>
                        r.type === 'peer_device_state' &&
                        r.peer_id === host_peer_id &&
                        r.webcam === true &&
                        r.audio === false &&
                        r.livestream === 'Late Joiner Stream' &&
                        r.talking === true,
                ],
                { timeout: 1000 },
            )
            .exec(() => {
                resolve_late_verified();
            });

        await Promise.all([
            host
                .exec(async () => {
                    await late_verified;
                })
                .sendJson({ type: 'leave_room' })
                .close()
                .expectClosed(),
            late_joiner
                .exec(async () => {
                    await late_verified;
                })
                .sendJson({ type: 'leave_room' })
                .close()
                .expectClosed(),
        ]);
    });
    it('can request viewing and stop viewing of a stream via peer_video stream_on and stream_off', async () => {
        expect.hasAssertions();

        const viewer_user = {
            id: uuidv4(),
            name: 'stream_viewer',
            email: `viewer.${uuidv4()}@example.com`,
            password_hash: '',
            group: 'admin',
        };
        await rebuttal.storage.createAccount(viewer_user, admin_password);

        let broadcaster_peer_id = '';
        let viewer_peer_id = '';

        let resolve_streaming!: () => void;
        const is_streaming = new Promise<void>((res) => {
            resolve_streaming = res;
        });

        let resolve_viewer_done!: () => void;
        const viewer_done = new Promise<void>((res) => {
            resolve_viewer_done = res;
        });

        const broadcaster = fx
            .connect_v1({
                device: device1,
                on_login: (r) => {
                    broadcaster_peer_id = r.peer_id;
                },
            })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === broadcaster_peer_id &&
                        r.room_id === room_voice.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice.id,
                ],
                { timeout: 1000 },
            )
            .sendJson({
                type: 'peer_device_state',
                webcam: false,
                audio: true,
                livestream: 'Terminal - yarn test',
                talking: false,
            })
            .exec(() => {
                expect(broadcaster_peer_id).toBeTruthy();
                resolve_streaming();
            });

        const viewer = fx
            .connect_v1({
                email: viewer_user.email,
                device: device1,
                on_login: (r) => {
                    viewer_peer_id = r.peer_id;
                },
            })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'join_room' &&
                        r.peer_id === viewer_peer_id &&
                        r.room_id === room_voice.id,
                    (r) =>
                        r.type === 'voice_session_started' &&
                        r.room_id === room_voice.id,
                ],
                { timeout: 1000 },
            );

        await Promise.all([
            broadcaster
                .waitForJson(
                    (r) =>
                        r.type === 'peer_video' &&
                        r.from === viewer_peer_id &&
                        r.to === broadcaster_peer_id &&
                        r.payload === 'stream_on',
                    { timeout: 1000 },
                )
                .waitForJson(
                    (r) =>
                        r.type === 'peer_video' &&
                        r.from === viewer_peer_id &&
                        r.to === broadcaster_peer_id &&
                        r.payload === 'stream_off',
                    { timeout: 1000 },
                )
                .exec(async () => {
                    await viewer_done;
                })
                .sendJson({
                    type: 'peer_device_state',
                    livestream: null,
                })
                .sendJson({ type: 'leave_room' })
                .close()
                .expectClosed(),
            viewer
                .exec(async () => {
                    await is_streaming;
                })
                .waitForJson(
                    (r) =>
                        r.type === 'peer_device_state' &&
                        r.peer_id === broadcaster_peer_id &&
                        r.livestream === 'Terminal - yarn test',
                    { timeout: 1000 },
                )
                .sendJson(() => ({
                    type: 'peer_video',
                    to: broadcaster_peer_id,
                    payload: 'stream_on',
                }))
                .sendJson(() => ({
                    type: 'peer_video',
                    to: broadcaster_peer_id,
                    payload: 'stream_off',
                }))
                .expectNoJson(
                    (r) =>
                        r.type === 'peer_video' &&
                        r.from === viewer_peer_id,
                    { timeout: 100 },
                )
                .exec(() => {
                    resolve_viewer_done();
                })
                .sendJson({ type: 'leave_room' })
                .close()
                .expectClosed(),
        ]);
    });
    it('broadcasts leave_room and removes peer from room.peers when a voice connection disconnects abruptly', async () => {
        const observer_user = {
            id: uuidv4(),
            name: 'observer_user',
            email: `observer.${uuidv4()}@example.com`,
            password_hash: '',
            group: 'admin',
        };
        await rebuttal.storage.createAccount(observer_user, admin_password);

        let leaver_peer_id = '';
        let resolve_observer_ready!: () => void;
        const observer_ready = new Promise<void>((res) => {
            resolve_observer_ready = res;
        });

        const leaver = fx
            .connect_v1({
                device: device1,
                on_login: (r) => {
                    leaver_peer_id = r.peer_id;
                },
            })
            .sendJson({ type: 'join_room', room_id: room_voice.id })
            .waitForJson((r) => r.type === 'voice_session_started' && r.room_id === room_voice.id, {
                timeout: 1000,
            })
            .exec(async () => {
                await observer_ready;
            })
            .close()
            .expectClosed();

        const observer = fx
            .connect_v1({
                email: observer_user.email,
                device: device1,
            })
            .waitForJson(
                (r) =>
                    r.type === 'update_rooms' &&
                    r.room_list.some(
                        (rm: v1_shared_room) =>
                            rm.id === room_voice.id && rm.peers.includes(leaver_peer_id),
                    ),
                { timeout: 1000 },
            )
            .exec(() => {
                resolve_observer_ready();
            })
            .waitForAllJson(
                [
                    (r) =>
                        r.type === 'leave_room' &&
                        r.peer_id === leaver_peer_id &&
                        r.room_id === room_voice.id,
                    (r) =>
                        r.type === 'update_rooms' &&
                        r.room_list.some(
                            (rm: v1_shared_room) =>
                                rm.id === room_voice.id && !rm.peers.includes(leaver_peer_id),
                        ),
                ],
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        await Promise.all([leaver, observer]);
    });

});