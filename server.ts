import express from 'express';
import { WebSocketServer } from 'ws';
import https from 'https';
import http from 'http';
import fs from 'fs';
import path from 'path';

import { event, priority, type Event } from './events.ts';

import { create_storage_guard } from './storage/guard.ts';
import { jsonstorage } from './storage/json.ts';
import { mysqlstorage } from './storage/mysql.ts';
import { sqlitestorage } from './storage/sqlite.ts';
import { type pluginInterface } from './plugin/interface.ts';
import {
    type PermissionsStorage,
    type AccountStorage,
} from './storage/types.ts';
import { env } from 'process';
import { v4 as uuidv4 } from 'uuid';
import type { v1_shared_room, v1_shared_user, UserUUID, RoomUUID, v1_shared_custom_window, ConnUUID, v1_shared_device_metadata, PeerUUID, v1_shared_room_type } from './protocol/iface/v1/shared.iface.ts';
import { type any_stc_packet } from './protocol/iface/all.iface.ts';
import { checker } from './protocol/checker.ts';
import { type contextMenu, type rebuttalSocket, type config, type rebuttalInternal } from './types.ts';
import protocolv0 from './handler/v0/p.ts';
import protocolv1 from './handler/v1/p.ts';
import { register_upload_route } from './handler/v1/http_upload.ts';


export async function create_rebuttal(config: config, config_path: string) {
    const app = express();
    app.use((req, res, next) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Referrer-Policy', 'no-referrer');

        if (req.path.startsWith('/uploads')) {
            res.setHeader(
                'Content-Security-Policy',
                "default-src 'none'; sandbox;",
            );
            res.setHeader('Content-Disposition', 'attachment');
        } else {
            const external = rebuttal.getExternalUrl();
            const script_src = external
                ? `script-src ${external}/js/ ${external}/invite/`
                : "script-src 'self'";
            const gravatar_origins = rebuttal.config.gravatarfallback
                ? ' https://gravatar.com https://*.gravatar.com'
                : '';

            res.setHeader(
                'Content-Security-Policy',
                [
                    "default-src 'self'",
                    script_src,
                    "style-src 'self' 'unsafe-inline'",
                    `img-src 'self' data: blob:${gravatar_origins}`,
                    "media-src 'self' blob:",
                    "connect-src 'self' ws: wss:",
                    "font-src 'self'",
                    "frame-src 'none'",
                    "object-src 'none'",
                    "base-uri 'self'",
                    "frame-ancestors 'none'",
                ].join('; '),
            );
        }
        next();
    });

    app.use(
        '/uploads',
        express.static('./uploads', {
            dotfiles: 'deny',
            index: false,
            setHeaders: (res) => {
                res.setHeader('X-Content-Type-Options', 'nosniff');
                res.setHeader(
                    'Content-Security-Policy',
                    "default-src 'none'; sandbox;",
                );
                res.setHeader('Content-Disposition', 'attachment');
            },
        }),
    );

    const plugins: pluginInterface[] = [];
    let storage = null;
    if (config.test_mode) {
        storage = create_storage_guard(await jsonstorage(null), config);
    } else {
        switch (config['storage']) {
            case 'mysql':
                {
                    const username = process.env.REBUTTAL_MYSQL_USERNAME ? process.env.REBUTTAL_MYSQL_USERNAME : "rebuttal";
                    const password = process.env.REBUTTAL_MYSQL_PASSWORD ? process.env.REBUTTAL_MYSQL_PASSWORD : "rebuttal";
                    const database = process.env.REBUTTAL_MYSQL_DATABASE ? process.env.REBUTTAL_MYSQL_DATABASE : "rebuttal";
                    const host = process.env.REBUTTAL_MYSQL_HOST ? process.env.REBUTTAL_MYSQL_HOST : "localhosts";
                    storage = create_storage_guard(await mysqlstorage(username, password, database, host, false), config);
                }
                break;
            case 'sqlite':
                storage = create_storage_guard(await sqlitestorage("data/data.sqlite"), config);
                break;
            case 'json':
                storage = create_storage_guard(await jsonstorage("data/data.json"), config);
                break;
        }
    }
    if (storage === null) {
        throw new Error('no storage');
    }

    if ('plugins' in config) {
        for (const plugin of config['plugins']) {
            const plugin_file_name = path.join('plugin', plugin + '.ts');
            if (fs.existsSync(plugin_file_name)) {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                const plugin_actual = await import('./' + plugin_file_name);
                // eslint-disable-next-line @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access
                plugins.push(plugin_actual.default);
            } else {
                console.log("Could not load '" + plugin_file_name + "'");
                throw new Error('unknown plugin');
            }
        }
    }
    function create_server(app: typeof express.application) {
        if (env.HTTP) {
            if (env.HTTP == "1") {
                return http.createServer({}, app);
            } else if (env.HTTP != "0") {
                throw new Error("Environment Variable HTTP can only be '1' or '0'. '1' Allows Unsecured connections to server");
            }
        }
        let key_path = './key.pem';
        let cert_path = './cert.pem';
        if (config.keypath) {
            key_path = config.keypath;
        }
        if (config.certpath) {
            cert_path = config.certpath;
        }
        if (!fs.existsSync(key_path)) {
            throw new Error('key file not found');
        }
        if (!fs.existsSync(cert_path)) {
            throw new Error('cert file not found');
        }
        const options = {
            key: fs.readFileSync(key_path),
            cert: fs.readFileSync(cert_path),
        };
        return https.createServer(options, app);
    };
    const server = create_server(app);


    const wss = new WebSocketServer({
        server: server,
        path: '/ipc',
    });
    const port = config['port'];
    if (!port) {
        throw new Error('Port not set');
    }
    let verbose = false;
    for (const arg of process.argv) {
        if (arg == "-v" || arg == "--verbose") {
            verbose = true;
        }
    }
    const rebuttal: rebuttalInternal = {
        verbose,
        config,
        pending_restart_config: {
            plugins: [...(config.plugins ?? [])],
            storage: config.storage,
            restart_required: false,
        },
        config_path,
        storage,
        server,
        app,
        wss,
        port,
        contextmenu: {
            user: new Array<contextMenu>(),
            text_room: new Array<contextMenu>(),
            voice_room: new Array<contextMenu>(),
            private_text_room: new Array<contextMenu>(),
            private_voice_room: new Array<contextMenu>(),
            message: new Array<contextMenu>(),
        },
        connections: new Array<rebuttalSocket>(),
        protocols: ['v1'],

        listen: function (port: number, hostname: string, fn: () => void) {
            if (this.server === null) {
                throw new Error('Not created before listen');
            }
            this.server.listen(port, hostname, fn);
        },
        close: function (fn: () => void) {
            this.server.close(fn);
        },

        populateNewConfig: async function () {
            const users = await this.storage.getAllAccounts();
            if (!users || users.length == 0) {
                // Should be run when no users are in config
                const user_uuid = uuidv4();
                let password: string = uuidv4();
                if (env.REBUTTAL_ADMIN_PASSWORD && env.REBUTTAL_ADMIN_PASSWORD.length > 6) {
                    password = env.REBUTTAL_ADMIN_PASSWORD;
                } else {
                    console.log('Created Root account : root@localhost');
                    console.log("Fallback randomly assigned password : " + password);
                    console.log("Make sure you reset this as soon as possible");
                }

                await this.storage.createAccount({
                    id: user_uuid,
                    name: 'root',
                    password_hash: '',
                    email: 'root@localhost',
                    group: 'admin',
                }, password);
                for (const perm of [
                    'createRoom',
                    'createPrivateRoom',
                    'adminPrivateRoom',
                    'createUser',
                    'renameRoom',
                    'renameUser',
                    'renameServer',
                    'removeRoom',
                    'removeUser',
                    'inviteUser',
                    'joinVoiceRoom',
                    'sendMessage',
                    'setUserGroup',
                    'setGroupPerm',
                    'changeMessage',
                    'noInviteFor',
                    'inviteUserAny',
                ]) {
                    await this.storage.addGroupPermission('admin', perm);
                }

                for (const perm of ['joinVoiceRoom', 'sendMessage', 'createPrivateRoom']) {
                    await this.storage.addGroupPermission('user', perm);
                }

                const room_uuid = uuidv4();
                await this.storage.createRoom({
                    id: room_uuid,
                    name: 'Main',
                    type: 'text',
                    position: 10,
                });

                const voice_uuid = uuidv4();
                await this.storage.createRoom({
                    id: voice_uuid,
                    name: 'Chat',
                    type: 'voice',
                    position: 5,
                });
            }
        },

        init: function () {
            this.wss.on('connection', (ws: rebuttalSocket) => {
                // Set all initial values
                ws.protocol_version = "";
                ws.id = null;
                ws.current_room = null;
                ws.name = "";
                ws.suppress = false;
                ws.peer_device_state = {
                    webcam: false,
                    audio: false,
                    livestream: null,
                    talking: false,
                };
                rebuttal.startConnection(ws);
            });

            // TODO Populate client context menu

            // TODO FINAL events for most events.

            // Get FINAL event callbacks
            event.listen('connectionnew', priority.FINAL, (event: Event) => {
                if (!event.cancelled) {
                    event.ref.send(JSON.stringify(event.welcomeObj));
                } else {
                    // TODO Decide what cancelling a new connection does
                }
            });
        },

        presentCustomWindow: function (ws: rebuttalSocket, window: v1_shared_custom_window) {
            this.sendTo(ws, { type: 'present_custom_window', window });
        },

        disconnectId: function (id: UserUUID) {
            for (const client of [...this.connections]) {
                if (client.id === id) {
                    client.close();
                }
            }
        },

        disconnectConn: function (conn_uuid: ConnUUID) {
            for (const client of [...this.connections]) {
                if (client.conn_id === conn_uuid) {
                    client.close();
                }
            }
        },

        getPeerSocket: function (peer_id: PeerUUID): rebuttalSocket | undefined {
            return this.connections.find(
                (c) => c.protocol_version === 'v1' && c.peer_id === peer_id,
            );
        },

        getPeersInRoom: function (roomid: RoomUUID): PeerUUID[] {
            const peers: PeerUUID[] = [];
            for (const connection of this.connections) {
                if (
                    connection.protocol_version === 'v1' &&
                    connection.id !== null &&
                    connection.peer_id !== null &&
                    connection.current_room === roomid
                ) {
                    peers.push(connection.peer_id);
                }
            }
            return peers;
        },

        sendToPeer: function (peer_id: PeerUUID, message: any_stc_packet): boolean {
            const target = this.getPeerSocket(peer_id);
            if (!target) {
                return false;
            }
            this.sendTo(target, message);
            return true;
        },

        syncPeerDeviceState: function (socket: rebuttalSocket, target?: rebuttalSocket) {
            if (!socket.peer_id || !socket.current_room) {
                return;
            }
            const packet: any_stc_packet = {
                type: 'peer_device_state',
                peer_id: socket.peer_id,
                webcam: socket.peer_device_state.webcam,
                audio: socket.peer_device_state.audio,
                livestream: socket.peer_device_state.livestream,
                talking: socket.peer_device_state.talking,
            };
            if (target) {
                this.sendTo(target, packet);
            } else {
                this.sendToRoom(socket.current_room, packet, socket);
            }
        },

        closeCustomWindow(ws: rebuttalSocket, window_id: string) {
            this.sendTo(ws, { type: 'close_custom_window', window_id });
        },

        sendToID: function (id: UserUUID, message: any_stc_packet) {

            for (const client of Object.values<rebuttalSocket>(
                this.connections,
            )) {
                if (client.id === id) {
                    this.sendTo(client, message);
                }
            }
        },
        sendTo: function (connection: rebuttalSocket, message: any_stc_packet) {
            if (this.verbose) {
                console.log("stc : " + JSON.stringify(message));
            }
            checker.any_stc_packet.check(message);
            connection.send(JSON.stringify(message));
        },

        sendToAll: function (
            clients: rebuttalSocket[],
            message: any_stc_packet,
            ownsocket?: rebuttalSocket | null,
        ) {
            for (const client of clients) {
                if (!ownsocket || client !== ownsocket) {
                    this.sendTo(client, message);
                }
            }
        },

        sendToAllV1: function (
            message: any_stc_packet,
            ownsocket?: rebuttalSocket | null,
        ) {
            const v1_clients = this.connections.filter(
                (c) => c.protocol_version === 'v1',
            );
            this.sendToAll(v1_clients, message, ownsocket);
        },

        sendToRoom: function (
            roomid: RoomUUID,
            message: any_stc_packet,
            ownsocket?: rebuttalSocket | null,
        ) {
            for (const client of Object.values<rebuttalSocket>(
                this.connections,
            )) {
                if (client.current_room === roomid && (!ownsocket || client !== ownsocket)) {
                    this.sendTo(client, message);
                }
            }
        },

        sendUpdateUsers: async function () {
            this.sendToAllV1({
                type: 'update_users',
                user_list: await this.updateUsers(),
            });
        },

        sendToRoomMembers: async function (
            roomid: RoomUUID,
            message: any_stc_packet,
            ownsocket?: rebuttalSocket | null,
        ) {
            const room = await this.storage.getRoomByID(roomid);
            if (!room) {
                return;
            }
            const is_private = room.owner !== undefined;
            const members = new Set(room.members ?? []);
            for (const client of this.connections) {
                if (client.protocol_version !== 'v1' || client.id === null) {
                    continue;
                }
                if (ownsocket && client === ownsocket) {
                    continue;
                }
                if (is_private && !members.has(client.id)) {
                    continue;
                }
                this.sendTo(client, message);
            }
        },

        sendUpdatesMessages: async function (roomid: RoomUUID) {
            let segnum = await this.storage.getTextRoomNewestSegment(roomid);
            if (!segnum) {
                segnum = 0;
            }
            await this.sendToRoomMembers(roomid, {
                type: 'update_text',
                room_id: roomid,
                segment: segnum,
                messages: await this.storage.getTextForRoom(roomid, segnum),
            });
        },

        sendUpdateRooms: async function (target?: rebuttalSocket) {
            const all_rooms = await this.updateRooms();
            const recipients = target ? [target] : this.connections;
            for (const client of recipients) {
                if (client.protocol_version !== 'v1' || client.id === null) {
                    continue;
                }
                const user_id = client.id;
                const visible_rooms = all_rooms.filter(
                    (r) => r.owner === undefined || r.members.includes(user_id),
                );
                this.sendTo(client, {
                    type: 'update_rooms',
                    room_list: visible_rooms,
                });
            }
        },

        sendPrivateRoomOverview: async function (target?: rebuttalSocket) {
            const all_rooms = await this.updateRooms();
            const private_rooms = all_rooms.filter((r) => r.owner !== undefined);
            const recipients = target ? [target] : this.connections;
            for (const client of recipients) {
                if (client.protocol_version !== 'v1' || client.id === null) {
                    continue;
                }
                const is_admin = await this.storage.getAccountPermission(
                    client.id,
                    'adminPrivateRoom',
                );
                if (is_admin) {
                    this.sendTo(client, {
                        type: 'private_room_overview',
                        rooms: private_rooms,
                    });
                }
            }
        },

        sendUpdateDevices: async function (id: UserUUID) {
            let base_devices: Awaited<ReturnType<typeof this.buildDeviceList>> | null = null;
            for (const sock of this.connections) {
                if (sock.protocol_version !== 'v1' || sock.id !== id || !sock.conn_id) continue;
                if (!base_devices) {
                    base_devices = await this.buildDeviceList(id, sock.conn_id);
                }
                const conn_id = sock.conn_id;
                this.sendTo(sock, {
                    type: 'update_devices',
                    devices: base_devices.map((d) => ({
                        ...d,
                        is_current: d.conn_id === conn_id,
                    })),
                });
            }
        },

        buildDeviceList: async function (id: UserUUID, current_conn_id: ConnUUID): Promise<v1_shared_device_metadata[]> {
            const trusted = await this.storage.getDevicesForUser(id);
            const active_conns = new Set(
                this.connections
                    .filter((c) => c.protocol_version === 'v1' && c.id === id && c.conn_id !== null)
                    .map((c) => c.conn_id),
            );
            return trusted.map((rec) => ({
                conn_id: rec.conn_uuid,
                trusted_at: rec.trusted_at,
                last_seen: rec.last_seen,
                online: active_conns.has(rec.conn_uuid),
                is_current: current_conn_id != null && rec.conn_uuid === current_conn_id,
                device: rec.device,
            }));
        },

        isUserConnected: function (userid: UserUUID) {
            return this.connections.some((c) => c.id === userid);
        },

        isUserSuppressed: function (userid: UserUUID) {
            return this.connections.some((c) => c.id === userid && c.suppress);
        },

        setUserSuppressed: function (userid: UserUUID, suppress: boolean) {
            for (const connection of this.connections) {
                if (connection.id === userid) {
                    connection.suppress = suppress;
                }
            }
        },

        getUser: function (account: AccountStorage): v1_shared_user {
            if (!('hidden' in account)) {
                account.hidden = false;
            }
            let connected = false;
            let suppressed = false;
            const peers: PeerUUID[] = [];
            for (const connection of this.connections) {
                if (connection.id && connection.id === account.id) {
                    connected = true;
                    if (connection.suppress) suppressed = true;
                    if (connection.protocol_version === 'v1' && connection.peer_id) {
                        peers.push(connection.peer_id);
                    }
                }
            }
            return {
                id: account.id,
                name: account.name,
                status: connected,
                avatar: account.avatar,
                hidden: account.hidden ? account.hidden : false,
                suppress: suppressed,
                peers,
                public_seen: account.public_seen ?? true,
            };
        },

        updateUsers: async function () {
            const users: v1_shared_user[] = [];
            const in_users = await this.storage.getAllAccounts();
            if (!in_users) {
                throw new Error('No users in user list');
            }
            for (const account of in_users) {
                users.push(this.getUser(account));
            }
            return users;
        },

        setRoom: async function (socket: rebuttalSocket, roomid: RoomUUID | null) {
            const room = roomid ? await this.storage.getRoomByID(roomid) : null;
            if (roomid && !room) {
                return;
            }
            if (room && room.type !== 'voice') {
                return;
            }
            if (socket.id == null || socket.peer_id == null) {
                console.log('User or Peer UUID invalid in setRoom');
                return;
            }
            if (room && room.owner !== undefined && !(room.members ?? []).includes(socket.id)) {
                return;
            }
            if (roomid === socket.current_room) {
                return;
            }

            if (socket.current_room) {
                const prev_room = socket.current_room;
                socket.current_room = null;
                socket.peer_device_state = {
                    audio: false,
                    webcam: false,
                    talking: false,
                    livestream: null,
                };
                await this.sendToRoomMembers(prev_room, {
                    type: 'leave_room',
                    peer_id: socket.peer_id,
                    room_id: prev_room,
                });
                if (socket.protocol_version === 'v1') {
                    this.sendTo(socket, {
                        type: 'voice_session_ended',
                        room_id: prev_room,
                    });
                }
            }

            socket.current_room = roomid;
            if (roomid) {
                await this.sendToRoomMembers(roomid, {
                    type: 'join_room',
                    peer_id: socket.peer_id,
                    room_id: roomid,
                });
                if (socket.protocol_version === 'v1') {
                    this.sendTo(socket, {
                        type: 'voice_session_started',
                        room_id: roomid,
                    });
                    for (const other of this.connections) {
                        if (
                            other !== socket &&
                            other.protocol_version === 'v1' &&
                            other.peer_id !== null &&
                            other.current_room === roomid
                        ) {
                            this.syncPeerDeviceState(other, socket);
                        }
                    }
                }
            }
            await this.sendUpdateRooms();
        },

        updateRooms: async function () {
            const array: v1_shared_room[] = [];
            const in_rooms = await this.storage.getAllRooms();
            if (!in_rooms) {
                throw new Error('Void rooms in update');
            }
            for (const room of in_rooms) {
                array.push({
                    id: room.id,
                    name: room.name,
                    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                    type: room.type as v1_shared_room_type,
                    peers: this.getPeersInRoom(room.id),
                    position: room.position,
                    owner: room.owner,
                    members: room.members ?? [],
                });
            }
            return array;
        },

        getGroups: async function () {
            const list: PermissionsStorage = {};
            const in_groups = await this.storage.getGroups();
            if (!in_groups) {
                throw new Error('Void in get groups');
            }
            for (const group of in_groups) {
                const in_perm = await this.storage.getGroupPermissionList(
                    group,
                );
                if (!in_perm) {
                    throw new Error('Void in permissions');
                }
                list[group] = in_perm;
            }
            return list;
        },

        startConnection: function (ws: rebuttalSocket) {
            ws.protocol_version = 'v0';
            ws.on('close', () => {
                event.trigger('connectionclose', { ref: ws }).catch((e) => {
                    console.log(e);
                });
                if (ws.id) {
                    const user_id = ws.id;
                    const peer_id = ws.peer_id;
                    const prev_room = ws.current_room;
                    ws.current_room = null;
                    ws.peer_device_state = {
                        audio: false,
                        webcam: false,
                        livestream: null,
                        talking: false,
                    };
                    const index = this.connections.indexOf(ws);
                    if (index !== -1) {
                        this.connections.splice(index, 1);
                    }

                    if (prev_room && peer_id) {
                        this.sendToRoomMembers(prev_room, {
                            type: 'leave_room',
                            peer_id,
                            room_id: prev_room,
                        }).catch((e) => {
                            console.log(e);
                        });
                    }

                    const still_connected = this.connections.some((c) => c.id === user_id);
                    if (!still_connected) {
                        this.sendToAllV1({
                            type: 'disconnect',
                            user_id,
                        });
                    }

                    if (ws.conn_id) {
                        this.sendUpdateDevices(user_id).catch((e) => {
                            console.log(e);
                        });
                    }
                    this.sendUpdateRooms().catch((e) => {
                        console.log(e);
                    });
                    this.sendUpdateUsers().catch((e) => {
                        console.log(e);
                    });
                }
            });

            ws.on('message', (msg: string) => {
                let data: unknown;
                try {
                    data = JSON.parse(msg);
                } catch (e: unknown) {
                    if (typeof e === 'string') {
                        ws.close(3001, 'Invalid JSON');
                    } else if (e instanceof Error) {
                        ws.close(3001, 'Invalid JSON');
                    }
                    return;
                }
                if (!(data != null && typeof data == 'object' && ('type' in data) && typeof data.type == 'string')) {
                    console.log(data);
                    ws.close(
                        3001,
                        'Invalid Packet',
                    );
                    return;
                }
                if (this.verbose) {
                    console.log("cts : " + JSON.stringify(data));
                }
                switch (ws.protocol_version) {
                    case 'v0':
                        protocolv0.handle(this, ws, data).catch((e) => {
                            console.log(e);
                            ws.close(
                                3001,
                                'Server error',
                            );
                        });

                        break;
                    case 'v1':
                        protocolv1.handle(this, ws, data).catch((e) => {
                            console.log(e);
                            ws.close(
                                3001,
                                'Server error',
                            );
                        });
                        break;
                    default:
                        ws.close(
                            3001,
                            'Invalid protocol : "' + ws.protocol_version + '"',
                        );
                }

            });
            event
                .trigger('connectionnew', {
                    ref: ws,
                    welcomeObj: {
                        type: 'connect',
                        name: this.config.servername,
                        message: this.config.servermotd ?? '',
                        icon: this.config.serverimg,
                        protocols: this.protocols,
                    },
                })
                .catch((e) => {
                    console.error(e);

                    ws.close(3005, "Server error");
                });
        },
        getExternalUrl(path = ''): string | null {
            const domain = this.config.externaldomain?.trim();
            if (!domain) {
                return null;
            }
            const clean_domain = domain.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
            const port_part =
                typeof this.config.externalport === 'number' && this.config.externalport > 0
                    ? `:${this.config.externalport}`
                    : '';
            const clean_path = path ? (path.startsWith('/') ? path : `/${path}`) : '';
            return `https://${clean_domain}${port_part}${clean_path}`;
        },

        saveConfig: function () {
            if (this.config.test_mode || this.config.allow_config_updates) {
                const saving: config = {
                    ...this.config,
                    plugins: [...this.pending_restart_config.plugins],
                    storage: this.pending_restart_config.storage,
                };
                this.config = saving;
                if (this.config.allow_config_updates) {
                    fs.writeFileSync(this.config_path, JSON.stringify(saving, null, 2));
                }

            }
        },

        acceptsConfigUpdates(): boolean {
            return this.config.allow_config_updates !== false;
        },

        sendServerConfig: async function (target?: rebuttalSocket) {
            const snapshot = {
                gravatar_fallback: this.config.gravatarfallback ?? null,
                infinite_signup: this.config.infinitesignup ?? null,
                external_domain: this.config.externaldomain ?? null,
                external_port: this.config.externalport ?? null,
                plugins: [...this.pending_restart_config.plugins],
                storage: this.pending_restart_config.storage,
                available_storage: ['json', 'sqlite', 'mysql'],
                restart_required: this.pending_restart_config.restart_required,
            };
            const recipients = target ? [target] : this.connections;
            for (const client of recipients) {
                if (client.protocol_version === 'v1' && client.id) {
                    const allowed = await this.storage.getAccountPermission(client.id, 'serverConfig');
                    if (allowed) {
                        this.sendTo(client, { type: 'server_config', config: snapshot });
                    }
                }
            }
        },

        sendUpdateServer: function () {
            this.sendToAllV1({
                type: 'update_server',
                name: this.config.servername ?? 'Rebuttal',
                img: this.config.serverimg ?? '',
                message: this.config.servermotd ?? '',
            });
        },

    };
    await rebuttal.populateNewConfig();
    // Prepare event system
    event.init();

    for (const plugin of plugins) {
        event
            .trigger('pluginprep', {
                plugin_name: plugin.plugin_name,
                ref: plugin,
            })
            .catch((e) => {
                console.log(e);
            });
        console.log(plugin);
        plugin.start(rebuttal).catch((e) => {
            console.log(e);
        });
        event
            .trigger('pluginstart', {
                plugin_name: plugin.plugin_name,
                ref: plugin,
            })
            .catch((e) => {
                console.log(e);
            });
    }

    event.trigger('serverprep', {}).catch((e) => {
        console.log(e);
    });
    register_upload_route(rebuttal);
    rebuttal.init();

    event.trigger('serverstart', {}).catch((e) => {
        console.log(e);
    });

    return rebuttal;
}
