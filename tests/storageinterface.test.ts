import { jsonstorage } from '../storage/json.ts';
import { mysqlstorage } from '../storage/mysql.ts';
import { sqlitestorage } from '../storage/sqlite.ts';
import { create_storage_guard } from '../storage/guard.ts';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { type BackendStorageInterface } from '../storage/interface.ts';
import { upload_manager } from '../handler/v1/upload_manager.ts';

let databasecouter = 0;

const backends_to_test: [string, () => Promise<BackendStorageInterface>][] = [
    ['json', () => { return jsonstorage(null) }],
    ['sqlite', () => { return sqlitestorage("") }],
];

if (process.env.TEST_MYSQL) {
    backends_to_test.push(
        ['mysql', () => { databasecouter++; return mysqlstorage('test', 'test', 'test' + databasecouter, '127.0.0.1', true) }]
    );
}


describe.each(backends_to_test)('storage handles data', (sname, storage_promise) => {
    it('Storage ' + sname + ' holds user data correctly', async () => {
        expect.assertions(10);
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });


        const user_uuid = uuidv4();
        const user_uuid2 = uuidv4();
        const user_uuid3 = uuidv4();
        const password: string = uuidv4();

        // Create users
        await storage.createAccount({
            id: user_uuid,
            name: 'test',
            password_hash: '',
            email: 'testuser@example.com',
            group: 'user',
        }, password);

        await storage.createAccount({
            id: user_uuid2,
            name: 'toast',
            password_hash: "",
            email: 'toast@example.com',
            group: 'user',
        }, password);

        await storage.createAccount({
            id: user_uuid3,
            name: 'third',
            password_hash: '',
            email: 'third@example.com',
            group: 'user',
        }, password);

        const u1 = await storage.getAccountByID(user_uuid);
        const u2 = await storage.getAccountByID(user_uuid2);
        expect(u1).not.toBeNull();
        expect(u2).not.toBeNull();
        if (u1 == null || u2 == null) {
            throw new Error("Somehow null returned");
        }

        // Users with the same password CANNOT match hashes
        expect(u1.password_hash).not.toEqual(
            u2.password_hash,
        );

        // Check user can login
        const returned_user = await storage.getAccountByLogin(
            'testuser@example.com',
            password,
        );
        expect(returned_user).toHaveProperty('name', 'test');
        expect(returned_user).toHaveProperty('id', user_uuid);

        // Delete first user and ensure subsequent users remain intact and deleted user cannot log in
        await storage.removeAccount(user_uuid);
        expect(await storage.getAccountByID(user_uuid)).toBeNull();
        expect(
            await storage.getAccountByLogin('testuser@example.com', password),
        ).toBeNull();
        expect(await storage.getAccountByID(user_uuid2)).toHaveProperty(
            'name',
            'toast',
        );
        expect(await storage.getAccountByID(user_uuid3)).toHaveProperty(
            'name',
            'third',
        );
        expect(await storage.getAllAccounts()).toMatchObject([
            {
                email: 'toast@example.com',
                group: 'user',
                id: user_uuid2,
                name: 'toast',
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                password_hash: expect.anything(),
            },
            {
                email: 'third@example.com',
                group: 'user',
                id: user_uuid3,
                name: 'third',
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                password_hash: expect.anything(),
            },
        ]);
        await storage.exit();
    });
    it('Storage ' + sname + ' holds plugin data correctly', async () => {
        expect.assertions(7);
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });


        // Twiddle plugin to see if it keeps sane
        await storage.setPluginData('testPlugin', 'key1', 'value1');
        await storage.setPluginData('testPlugin', 'key2', 'value2');
        await storage.setPluginData('notATestPlugin', 'key1', 'notvalue1');

        expect(await storage.getPluginData('testPlugin', 'key1')).toBe(
            'value1',
        );
        expect(await storage.getPluginData('testPlugin', 'key2')).toBe(
            'value2',
        );
        expect(await storage.getAllPluginData('notATestPlugin')).toMatchObject({
            key1: 'notvalue1',
        });

        await storage.setPluginData('testPlugin', 'key2', 'updatedValue');
        await storage.deleteAllPluginData('notATestPlugin');

        expect(await storage.getAllPluginData('testPlugin')).toMatchObject({
            key1: 'value1',
            key2: 'updatedValue',
        });
        expect(await storage.getAllPluginData('notATestPlugin')).toMatchObject(
            {},
        );
        expect(await storage.getAllPluginData('zero')).toMatchObject({});
        await storage.deletePluginData('zero', 'zero');

        await storage.deletePluginData('testPlugin', 'key1');
        expect(await storage.getAllPluginData('testPlugin')).toMatchObject({
            key2: 'updatedValue',
        });
        await storage.exit();
    });
    it('Storage ' + sname + ' holds message data correctly', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(36);
        const room_uuid = uuidv4();
        const user_uuid = uuidv4();
        for (let count = 0; count < 20; count++) {
            await storage.addNewMessage(
                room_uuid,
                user_uuid,
                {
                    text: ' Message ' + count,
                    tags: [],
                    url: [],
                    attachment: [],
                    reply: [],
                },
            );
        }



        const segment = await storage.getTextRoomNewestSegment(room_uuid);
        expect(segment).toBe(3);
        let messages = await storage.getTextForRoom(room_uuid, segment);
        expect(messages).toHaveLength(5);
        for (const message of messages) {
            expect(message.user_id).toBe(user_uuid);
            expect(message.text).toContain(' Message ');
            expect(message.url).toEqual([]);
            expect(message.type).toBeFalsy();
            expect(message.img).toBe('');
        }

        const oldmessage = messages[1];
        oldmessage.text = 'A whole new meaning';
        expect(oldmessage.ref.idx).not.toBe(undefined);
        expect(oldmessage.ref.idx).not.toBeNull();

        await storage.updateMessage(
            oldmessage,
        );
        messages = await storage.getTextForRoom(room_uuid, segment);

        expect(messages[1]).toMatchObject({
            ref: {
                idx: 16,
                room_id: room_uuid,
            },
            tags: [],
            text: 'A whole new meaning',
            user_id: user_uuid,
            user_name: '',
            url: [],
            attachment: [],
            reply: [],
            reacts: {},
            img: '',
            type: null,
        });

        // Delete message
        expect(messages[0].ref.idx).not.toBeNull();
        await storage.removeMessage(room_uuid, messages[0].ref.idx);

        messages = await storage.getTextForRoom(room_uuid, segment);

        expect(messages[1]).toMatchObject({
            ref: {
                idx: 16,
                room_id: room_uuid,
            },
            tags: [],
            text: 'A whole new meaning',
            user_id: user_uuid,
            user_name: '',
        });
        expect(messages[0]).toMatchObject({
            ref: {
                idx: 15,
                room_id: room_uuid,
            },
            text: '*Message Removed*',
            user_id: user_uuid,
        });

        expect(await storage.getMessage(uuidv4(), 0)).toBeNull();
        expect(await storage.getMessage(room_uuid, 10000)).toBeNull();
        expect(await storage.getMessage(room_uuid, 15)).toMatchObject({
            text: '*Message Removed*',
            user_id: user_uuid,
        });
        await storage.exit();
    });

    it('Storage ' + sname + ' correctly handles invites', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(2);
        // Prove invites don't crash
        // This gets covered by invite.test.js
        const invite_uuid = uuidv4();
        await storage.generateSignUp('user', invite_uuid);
        expect(await storage.expendSignUp(invite_uuid)).toBe('user');
        expect(await storage.expendSignUp(uuidv4())).toBe(null);
        await storage.exit();
    });
    it('Storage ' + sname + ' holds group data correctly', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(12);
        const user_uuid = uuidv4();
        await storage.addGroupPermission('admin', 'createRoom');
        await storage.createAccount({
            id: user_uuid,
            name: 'adminname',
            email: 'adminperson@example.com',
            group: 'admin',
            password_hash: '',
        }, 'somethinglonger');
        expect(await storage.getAccountByID(user_uuid)).toHaveProperty(
            'group',
            'admin',
        );
        expect(await storage.getGroupPermission('admin', 'createRoom')).toBe(
            true,
        );
        expect(await storage.getAccountPermission(user_uuid, 'createRoom')).toBe(
            true,
        );
        // Check permissions
        await storage.addGroupPermission('newgroup', 'canjumpslightlyhigher');
        await storage.setAccountGroup(user_uuid, 'newgroup');
        expect(await storage.getAccountByID(user_uuid)).toMatchObject({
            group: 'newgroup',
        });
        expect(await storage.getGroupPermissionList('newgroup')).toMatchObject([
            'canjumpslightlyhigher',
        ]);
        await storage.addGroupPermission('newgroup', 'cansitdown');
        await storage.addGroupPermission('oldgroup', 'canthrow');
        expect(await storage.getGroupPermission('newgroup', 'cansitdown')).toBe(
            true,
        );
        expect(await storage.getGroupPermission('newgroup', 'canthrow')).toBe(
            false,
        );
        expect(await storage.getGroupPermission('oldgroup', 'canthrow')).toBe(
            true,
        );

        expect(await storage.getGroups()).toMatchObject([
            'admin',
            'newgroup',
            'oldgroup',
        ]);

        await storage.removeGroupPermission('newgroup', 'cansitdown');

        expect(await storage.getGroupPermissionList('newgroup')).toMatchObject([
            'canjumpslightlyhigher',
        ]);

        await storage.addGroupPermission('newgroup', 'canjumpslightlyhigher');

        expect(await storage.getGroupPermissionList('newgroup')).toMatchObject([
            'canjumpslightlyhigher',
        ]);

        await storage.removeGroup('newgroup');
        expect(await storage.getGroups()).toMatchObject(['admin', 'oldgroup']);
        await storage.exit();
    });

    it('Storage ' + sname + ' updates account details', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(1);
        const user_uuid = uuidv4();
        await storage.addGroupPermission('admin', 'createRoom');
        const user = {
            id: user_uuid,
            name: 'adminname',
            email: 'adminperson2@example.com',
            group: 'admin',
            password_hash: '',
            avatar: './img/test.png',
            hidden: true,
        };
        await storage.createAccount(user, 'somethinglonger');
        user.name = 'notanadmin';
        await storage.updateAccount(user);
        expect(await storage.getAccountByID(user.id)).toMatchObject({
            name: 'notanadmin',
        });
        await storage.exit();
    });
    it('Storage ' + sname + ' holds room data correctly', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(5);
        const room_uuid = uuidv4();
        const room_uuid2 = uuidv4();
        // Test room operations
        await storage.createRoom({
            id: room_uuid,
            name: 'testroom',
            type: 'text',
            position: 5,
        });
        expect(await storage.getRoomByID(room_uuid)).toMatchObject({
            id: room_uuid,
            name: 'testroom',
            type: 'text',
            position: 5,
        });

        await storage.updateRoom({
            type: 'text',
            name: 'realroom',
            id: room_uuid,
            position: 4,
        });
        expect(await storage.getRoomByID(room_uuid)).toMatchObject({
            id: room_uuid,
            name: 'realroom',
            type: 'text',
        });

        await storage.createRoom({
            id: room_uuid2,
            name: 'testroomtoo',
            type: 'text',
            position: 10,
        });

        expect(await storage.getAllRooms()).toMatchObject([
            {
                id: room_uuid,
                name: 'realroom',
                type: 'text',
            },
            {
                id: room_uuid2,
                name: 'testroomtoo',
                type: 'text',
            },
        ]);

        // Delete room
        await storage.removeRoom(room_uuid);
        expect(await storage.getRoomByID(room_uuid)).toBeNull();
        expect(await storage.getAllRooms()).toMatchObject([
            {
                id: room_uuid2,
                name: 'testroomtoo',
                type: 'text',
            },
        ]);
        await storage.exit();
    });
    it('Storage ' + sname + ' returns null for non-existant user id', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(1);
        expect(await storage.getAccountByID(uuidv4())).toBeNull();
        await storage.exit();
    });
    it('Storage ' + sname + ' return null for failed login', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(1);
        expect(await storage.getAccountByLogin('name', 'password999')).toBeNull();
        await storage.exit();
    });
    it('Storage ' + sname + ' returns empty array for empty message segment', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(1);
        const room_uuid = uuidv4();
        await storage.createRoom({
            id: room_uuid,
            name: 'testroom',
            type: 'text',
            position: 11,
        });
        expect(await storage.getTextForRoom(room_uuid, 9001)).toEqual(
            expect.arrayContaining([]),
        );
        await storage.exit();
    });
    it('Storage ' + sname + ' returns segment zero when asked for newest segment of non-existant room', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(1);
        const seg = await storage.getTextRoomNewestSegment(uuidv4());
        expect(seg).toBe(0);
        await storage.exit();
    });
    it('Storage ' + sname + ' returns false when asked for non-existant users permission', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(1);
        expect(await storage.getAccountPermission(uuidv4(), 'canfly')).toBe(
            false,
        );
        await storage.exit();
    },
    );
    it('Storage ' + sname + ' returns empty array when asked for permission list for non-existant group', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(1);
        expect(await storage.getGroupPermissionList('akira')).toEqual(
            expect.arrayContaining([]),
        );
        await storage.exit();
    },
    );
    it('Storage ' + sname + ' returns false when asked if non-existant group has a permission', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(1);
        expect(await storage.getGroupPermission('akira', 'canfly')).toEqual(
            false,
        );
        await storage.exit();
    });
    it('Storage ' + sname + ' can change account password', async () => {
        expect.assertions(5);
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        const userid = uuidv4();
        const user_password1 = 'super1passplz';
        const user_password2 = 'super2passplz';
        const user_email = 'testuser1@example.com';
        await storage.createAccount({
            id: userid,
            name: 'test1',
            password_hash: '',
            email: user_email,
            group: 'user',
        }, user_password1);
        const u1 = await storage.getAccountByLogin(user_email, user_password1);
        expect(u1).not.toBeNull();
        expect(u1).toMatchObject({ id: userid });
        expect(
            await storage.getAccountByLogin(user_email, user_password2),
        ).toBeNull();

        await storage.setAccountPassword(userid, user_password2);

        expect(
            await storage.getAccountByLogin(user_email, user_password2),
        ).toMatchObject({
            id: userid,
        });
        expect(
            await storage.getAccountByLogin(user_email, user_password1),
        ).toBeNull();
        await storage.exit();

    });
    it('Storage ' + sname + ' returns null for unknown plugin data', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: []
        });
        expect.assertions(2);
        await storage.setPluginData('webclient', 'realdata', '1');
        expect(
            await storage.getPluginData('fakeplugin', 'fakeindex'),
        ).toBeNull();
        expect(
            await storage.getPluginData('webclient', 'fakedata'),
        ).toBeNull();
        await storage.exit();
    });
    it('Storage ' + sname + ' stores are retreives 2FA details', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: [],
        });
        expect.assertions(8);
        const user_uuid = uuidv4();
        const conn_uuid1 = uuidv4();
        const conn_uuid2 = uuidv4();
        await storage.createAccount({
            id: user_uuid,
            name: 'twofauser',
            password_hash: '',
            email: 'twofa@example.com',
            group: 'user',
            two_factor_secret: 'JBSWY3DPEHPK3PXP',
        }, 'supersecurepassword');

        const fetched = await storage.getAccountByID(user_uuid);
        expect(fetched).toMatchObject({
            id: user_uuid,
            two_factor_secret: 'JBSWY3DPEHPK3PXP',
        });

        const now = Date.now();
        await storage.updateDeviceTrust({
            conn_uuid: conn_uuid1,
            user_id: user_uuid,
            device: { os: 'Linux', client: 'RebuttalWeb', type: 'desktop' },
            trusted_at: now,
            last_seen: now,
            last_full_2fa_at: now,
        });
        await storage.updateDeviceTrust({
            conn_uuid: conn_uuid2,
            user_id: user_uuid,
            device: { os: 'Android', client: 'RebuttalMobile', type: 'mobile' },
            trusted_at: now,
            last_seen: now,
            last_full_2fa_at: now,
        });

        expect(await storage.getDeviceTrust(conn_uuid1)).toMatchObject({
            conn_uuid: conn_uuid1,
            user_id: user_uuid,
            device: { os: 'Linux', client: 'RebuttalWeb', type: 'desktop' },
        });
        expect(await storage.getDeviceTrust(uuidv4())).toBeNull();
        expect(await storage.getDevicesForUser(user_uuid)).toHaveLength(2);

        // Update existing device trust record
        await storage.updateDeviceTrust({
            conn_uuid: conn_uuid1,
            user_id: user_uuid,
            device: { os: 'Linux', client: 'RebuttalWeb', type: 'desktop' },
            trusted_at: now,
            last_seen: now + 5000,
            last_full_2fa_at: now + 5000,
        });
        expect(await storage.getDeviceTrust(conn_uuid1)).toMatchObject({
            last_seen: now + 5000,
        });

        // Remove single device
        await storage.removeDeviceTrust(conn_uuid1);
        expect(await storage.getDeviceTrust(conn_uuid1)).toBeNull();
        expect(await storage.getDevicesForUser(user_uuid)).toHaveLength(1);

        // Removing account cascades to remaining device trust records
        await storage.removeAccount(user_uuid);
        expect(await storage.getDevicesForUser(user_uuid)).toHaveLength(0);
        await storage.exit();
    });

    it('Storage ' + sname + ' stores seen markers monotonically and retrieves per-user and global markers', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: [],
        });
        expect.assertions(8);
        const user1 = uuidv4();
        const user2 = uuidv4();
        const room1 = uuidv4();
        const room2 = uuidv4();

        expect(await storage.getSeenMarkersForUser(user1)).toEqual([]);
        expect(await storage.getAllSeenMarkers()).toEqual([]);

        await storage.setSeenMarker(user1, room1, 5);
        await storage.setSeenMarker(user1, room2, 12);
        await storage.setSeenMarker(user2, room1, 3);

        // Regression attempt
        await storage.setSeenMarker(user1, room1, 2);
        expect(await storage.getSeenMarkersForUser(user1)).toEqual(
            expect.arrayContaining([
                { user_id: user1, room_id: room1, idx: 5 },
                { user_id: user1, room_id: room2, idx: 12 },
            ]),
        );

        // Forward attempt
        await storage.setSeenMarker(user1, room1, 9);
        const user1_markers = await storage.getSeenMarkersForUser(user1);
        expect(user1_markers).toHaveLength(2);
        expect(user1_markers).toEqual(
            expect.arrayContaining([
                { user_id: user1, room_id: room1, idx: 9 },
                { user_id: user1, room_id: room2, idx: 12 },
            ]),
        );

        const all_markers = await storage.getAllSeenMarkers();
        expect(all_markers).toHaveLength(3);
        expect(all_markers).toEqual(
            expect.arrayContaining([
                { user_id: user1, room_id: room1, idx: 9 },
                { user_id: user1, room_id: room2, idx: 12 },
                { user_id: user2, room_id: room1, idx: 3 },
            ]),
        );

        // Deleting user1 removes their seen markers
        await storage.removeAccount(user1);
        expect(await storage.getSeenMarkersForUser(user1)).toEqual([]);
        await storage.exit();
    });

    it('Storage ' + sname + ' stores private room owner and members', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: [],
        });
        expect.assertions(5);
        const owner_id = uuidv4();
        const member_id = uuidv4();
        const added_id = uuidv4();
        const private_room_id = uuidv4();
        const public_room_id = uuidv4();

        await storage.createRoom({
            id: private_room_id,
            name: 'Private Room',
            type: 'text',
            position: 1,
            owner: owner_id,
            members: [owner_id, member_id],
        });
        await storage.createRoom({
            id: public_room_id,
            name: 'Public Room',
            type: 'text',
            position: 2,
        });

        const fetched_private = await storage.getRoomByID(private_room_id);
        expect(fetched_private).toMatchObject({
            id: private_room_id,
            owner: owner_id,
            members: [owner_id, member_id],
        });

        const fetched_public = await storage.getRoomByID(public_room_id);
        expect(fetched_public?.owner).toBeUndefined();

        // Update owner and members list
        await storage.updateRoom({
            id: private_room_id,
            name: 'Private Room Renamed',
            type: 'text',
            position: 1,
            owner: member_id,
            members: [member_id, added_id],
        });

        const updated_private = await storage.getRoomByID(private_room_id);
        expect(updated_private).toMatchObject({
            id: private_room_id,
            name: 'Private Room Renamed',
            owner: member_id,
            members: [member_id, added_id],
        });

        const all_rooms = await storage.getAllRooms();
        expect(all_rooms).toHaveLength(2);
        expect(all_rooms.find((r) => r.id === private_room_id)?.members).toEqual([
            member_id,
            added_id,
        ]);
        await storage.exit();
    });

    it('Storage ' + sname + ' persists attachments, replies, reacts, and timestamps on messages', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: [],
        });
        expect.assertions(6);
        const room_uuid = uuidv4();
        const user1 = uuidv4();
        const user2 = uuidv4();
        const created_ts = 1000;
        const edited_ts = 2000;

        const tmp_src = path.join(os.tmpdir(), `rebuttal_test_${uuidv4()}.png`);
        await fs.promises.copyFile(path.resolve('./tests/white.png'), tmp_src);
        const uploaded = await upload_manager.commit_upload({
            namespace: user1,
            upload_uuid: uuidv4(),
            original_file_name: 'test.png',
            canonical_ext: 'png',
            mime_type: 'image/png',
            temp_path: tmp_src,
            thumb_temp_path: `${tmp_src}.webp`,
            has_thumbnail: false,
        });

        try {
            const created = await storage.addNewMessage(
                room_uuid,
                user1,
                {
                    text: 'message with metadata',
                    url: ['https://example.com'],
                    tags: [user2],
                    attachment: [uploaded.path],
                    reply: [{ room_id: room_uuid, idx: 0 }],
                },
            );
            await storage.updateMessage({
                ...created,
                reacts: { [user1]: '👍', [user2]: '🔥' },
                created_at: created_ts,
            });

            const initial = await storage.getMessage(room_uuid, 0);
            expect(initial).toEqual({
                ref: { room_id: room_uuid, idx: 0 },
                text: 'message with metadata',
                url: ['https://example.com'],
                user_id: user1,
                tags: [user2],
                attachment: [uploaded],
                reply: [{ room_id: room_uuid, idx: 0 }],
                reacts: { [user1]: '👍', [user2]: '🔥' },
                type: null,
                user_name: '',
                img: '',
                created_at: created_ts,
                edited_at: null,
            });

            // Update message with edited_at and modified reacts
            await storage.updateMessage({
                ref: { room_id: room_uuid, idx: 0 },
                text: 'edited message with metadata',
                url: ['https://example.com'],
                user_id: user1,
                tags: [user2],
                attachment: [uploaded],
                reply: [{ room_id: room_uuid, idx: 0 }],
                reacts: { [user2]: '🔥' },
                type: null,
                user_name: '',
                img: '',
                created_at: created_ts,
                edited_at: edited_ts,
            });

            const updated = await storage.getMessage(room_uuid, 0);
            expect(updated?.created_at).toBe(created_ts);
            expect(updated?.edited_at).toBe(edited_ts);
            expect(updated?.reacts).toEqual({ [user2]: '🔥' });

            // Remove message preserves created_at, sets edited_at, and clears metadata
            await storage.removeMessage(room_uuid, 0);
            const removed = await storage.getMessage(room_uuid, 0);
            expect(removed).toMatchObject({
                text: '*Message Removed*',
                url: [],
                attachment: [],
                reply: [],
                reacts: {},
                created_at: created_ts,
            });
            expect(removed?.edited_at).not.toBeNull();
        } finally {
            await upload_manager.delete_all_uploads(user1);
        }
        await storage.exit();
    });

    it('Storage ' + sname + ' persists public_seen flag on user accounts', async () => {
        const storage = create_storage_guard(await storage_promise(), {
            storage: 'json',
            plugins: [],
        });
        expect.assertions(4);
        const default_user = uuidv4();
        const private_seen_user = uuidv4();

        await storage.createAccount(
            {
                id: default_user,
                name: 'defaultseen',
                email: 'defaultseen@example.com',
                password_hash: '',
                group: 'user',
            },
            'password1234',
        );
        await storage.createAccount(
            {
                id: private_seen_user,
                name: 'privateseen',
                email: 'privateseen@example.com',
                password_hash: '',
                group: 'user',
                public_seen: false,
            },
            'password1234',
        );

        const u_default = await storage.getAccountByID(default_user);
        expect(u_default?.public_seen ?? true).toBe(true);

        const u_private = await storage.getAccountByID(private_seen_user);
        expect(u_private?.public_seen).toBe(false);

        if (u_private) {
            u_private.public_seen = true;
            await storage.updateAccount(u_private);
        }
        expect((await storage.getAccountByID(private_seen_user))?.public_seen).toBe(true);

        const all = await storage.getAllAccounts();
        expect(all.find((u) => u.id === private_seen_user)?.public_seen).toBe(true);
        await storage.exit();
    });

});
