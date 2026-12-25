/* eslint-disable @typescript-eslint/consistent-type-assertions */
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { expect } from '@jest/globals';
import iconv_lite from 'iconv-lite';
import {
    create_test_fixture,
    test_devices,
    type test_fixture,
} from './../typed_server.ts';
import type { AccountStorage } from '../../storage/types.ts';
import type {
    v1_shared_upload,
    v1_shared_user,
} from '../../protocol/iface/v1/shared.iface.ts';

iconv_lite.encodingExists('foo');

describe('protocol v1 uploads', () => {
    let fx!: test_fixture;
    const tracked_user_ids: string[] = [];
    const white_png_buf = fs.readFileSync('./tests/white.png');

    beforeEach(async () => {
        fx = await create_test_fixture();
        tracked_user_ids.length = 0;
        tracked_user_ids.push(fx.admin_user.id);
    });

    afterEach(async () => {
        await fx.teardown();
        for (const uid of tracked_user_ids) {
            await fs.promises.rm(path.join('./uploads', uid), {
                recursive: true,
                force: true,
            });
        }
    });

    function post_upload(opts: {
        user_id: string;
        conn_id: string;
        password: string;
        file_name: string;
        buffer: Buffer;
        content_type?: string;
    }) {
        return request(fx.rebuttal.app)
            .post('/upload')
            .set('X-User-Id', opts.user_id)
            .set('X-Conn-Id', opts.conn_id)
            .set('X-Password', Buffer.from(opts.password, 'utf8').toString('base64')).attach('file', opts.buffer, {
                filename: opts.file_name,
                contentType: opts.content_type ?? 'application/octet-stream',
            });
    }

    it('rejects unauthenticated or untrusted device uploads', async () => {
        expect.hasAssertions();
        const trusted_conn_id = uuidv4();

        // Establish conn_id
        await fx
            .connect_v1({ conn_id: trusted_conn_id })
            .close()
            .expectClosed();

        // Wrong password
        const bad_pass_res = await post_upload({
            user_id: fx.admin_user.id,
            conn_id: trusted_conn_id,
            password: 'WrongPassword123!',
            file_name: 'avatar.png',
            buffer: white_png_buf,
        });
        expect(bad_pass_res.status).toBe(401);

        // Unknown conn_id
        const bad_conn_res = await post_upload({
            user_id: fx.admin_user.id,
            conn_id: uuidv4(),
            password: fx.admin_password,
            file_name: 'avatar.png',
            buffer: white_png_buf,
        });
        expect(bad_conn_res.status).toBe(401);
    });

    it('uploads a valid image via HTTP POST, broadcasts update_uploads, and lists user uploads', async () => {
        expect.hasAssertions();
        const conn_id = uuidv4();
        let uploaded!: v1_shared_upload;

        await fx
            .connect_v1({ conn_id })
            .exec(async () => {
                const res = await post_upload({
                    user_id: fx.admin_user.id,
                    conn_id,
                    password: fx.admin_password,
                    file_name: '../evil/avatar.png',
                    buffer: white_png_buf,
                });

                if (res.status !== 200) {
                    throw new Error(`Upload failed (${res.status}): ${JSON.stringify(res.body)}`);
                }
                expect(res.status).toBe(200);

                uploaded = res.body as v1_shared_upload;
                expect(uploaded.user_id).toBe(fx.admin_user.id);
                expect(uploaded.file_name).toMatch(/_avatar\.png$/);
                expect(uploaded.mime_type).toBe('image/png');
                expect(uploaded.size).toBeGreaterThan(0);
                expect(uploaded.thumbnail).toBeDefined();
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'update_uploads') {
                        return false;
                    }
                    expect(r.user_id).toBe(fx.admin_user.id);
                    expect(r.uploads).toHaveLength(1);
                    expect(r.uploads[0].path).toBe(uploaded.path);
                    expect(r.uploads[0].mime_type).toBe('image/png');
                    expect(r.uploads[0].thumbnail).toBe(uploaded.thumbnail);
                    return true;
                },
                { timeout: 2000, label: 'broadcast update_uploads after HTTP POST' },
            )
            .sendJson({ type: 'list_uploads' })
            .waitForJson(
                (r) =>
                    r.type === 'update_uploads' &&
                    r.user_id === fx.admin_user.id &&
                    r.uploads.length === 1 &&
                    r.uploads[0].path === uploaded.path,
                { timeout: 1000, label: 'list_uploads response' },
            )
            .close()
            .expectClosed();
    });

    it('rejects unsupported uploads', async () => {
        expect.hasAssertions();
        const conn_id = uuidv4();

        await fx
            .connect_v1({ conn_id })
            .close()
            .expectClosed();

        const res = await post_upload({
            user_id: fx.admin_user.id,
            conn_id,
            password: fx.admin_password,
            file_name: 'notes.txt',
            buffer: Buffer.from('plain text'),
            content_type: 'text/plain',
        });

        expect([400, 415]).toContain(res.status);
    });

    it('sets and unsets user avatar using an owned upload', async () => {
        expect.hasAssertions();
        const conn_id = uuidv4();
        let uploaded_path = '';

        await fx
            .connect_v1({ conn_id })
            .exec(async () => {
                const res = await post_upload({
                    user_id: fx.admin_user.id,
                    conn_id,
                    password: fx.admin_password,
                    file_name: 'my_avatar.png',
                    buffer: white_png_buf,
                });
                expect(res.status).toBe(200);
                uploaded_path = (res.body as v1_shared_upload).path;
            })
            .waitForJson(
                (r) => r.type === 'update_uploads' && r.uploads.some((u) => u.path === uploaded_path),
                { timeout: 2000 },
            )
            .sendJson(() => ({
                type: 'set_avatar',
                path: uploaded_path,
            }))
            .waitForJson(
                (r) => {
                    if (r.type !== 'update_users') {
                        return false;
                    }
                    const me = r.user_list.find(
                        (u: v1_shared_user) => u.id === fx.admin_user.id,
                    );
                    return me?.avatar === uploaded_path;
                },
                { timeout: 1000 },
            )
            .sendJson({
                type: 'set_avatar',
                path: null,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'update_users') {
                        return false;
                    }
                    const me = r.user_list.find(
                        (u: v1_shared_user) => u.id === fx.admin_user.id,
                    );
                    if (!me || me.avatar === uploaded_path) {
                        return false;
                    }
                    expect(me.avatar).toContain('://0.gravatar.com/avatar/');
                    return true;
                },
                { timeout: 1000 },
            )
            .sendJson({ type: 'list_uploads' })
            .waitForJson(
                (r) =>
                    r.type === 'update_uploads' &&
                    r.uploads.some((u) => u.path === uploaded_path),
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('sets server image as admin, denies user', async () => {
        expect.hasAssertions();
        await fx.rebuttal.storage.addGroupPermission('admin', 'serverConfig');

        const regular_user: AccountStorage = {
            id: uuidv4(),
            name: 'regularuploader',
            email: 'regular.uploader@example.com',
            password_hash: '',
            group: 'user',
        };
        const regular_pass = 'RegularUploader123!';
        tracked_user_ids.push(regular_user.id);
        await fx.rebuttal.storage.createAccount(regular_user, regular_pass);

        const admin_conn_id = uuidv4();
        let uploaded_path = '';

        await fx
            .connect_v1({ conn_id: admin_conn_id })
            .exec(async () => {
                const res = await post_upload({
                    user_id: fx.admin_user.id,
                    conn_id: admin_conn_id,
                    password: fx.admin_password,
                    file_name: 'server_icon.png',
                    buffer: white_png_buf,
                });
                expect(res.status).toBe(200);
                uploaded_path = (res.body as v1_shared_upload).path;
            })
            .waitForJson(
                (r) => r.type === 'update_uploads' && r.uploads.some((u) => u.path === uploaded_path),
                { timeout: 2000 },
            )
            .sendJson(() => ({
                type: 'set_server_image',
                path: uploaded_path,
            }))
            .waitForJson(
                (r) => r.type === 'update_server' && r.img === uploaded_path,
                { timeout: 1000 },
            )
            .sendJson({
                type: 'set_server_image',
                path: null,
            })
            .waitForJson(
                (r) => r.type === 'update_server' && r.img === '',
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        await fx
            .connect_v1({
                email: regular_user.email,
                password: regular_pass,
                device: test_devices.webapp,
            })
            .sendJson({
                type: 'set_server_image',
                path: null,
            })
            .waitForJson(
                (r) => r.type === 'warning',
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });
    it('deletes own uploads and tests admin of users uploads', async () => {
        expect.hasAssertions();
        await fx.rebuttal.storage.addGroupPermission('admin', 'manageUserUploads');
        const owner_user: AccountStorage = {
            id: uuidv4(),
            name: 'uploadowner',
            email: 'upload.owner@example.com',
            password_hash: '',
            group: 'user',
        };
        const other_user: AccountStorage = {
            id: uuidv4(),
            name: 'notupload',
            email: 'upload.notr@example.com',
            password_hash: '',
            group: 'user',
        };
        const user_pass = 'UploadOwnerPass123!';
        tracked_user_ids.push(owner_user.id, other_user.id);
        await fx.rebuttal.storage.createAccount(owner_user, user_pass);
        await fx.rebuttal.storage.createAccount(other_user, user_pass);
        const owner_conn_id = uuidv4();
        let first_upload!: v1_shared_upload;
        let second_upload!: v1_shared_upload;
        await fx
            .connect_v1({
                email: owner_user.email,
                password: user_pass,
                conn_id: owner_conn_id,
            })
            .exec(async () => {
                const res1 = await post_upload({
                    user_id: owner_user.id,
                    conn_id: owner_conn_id,
                    password: user_pass,
                    file_name: 'one.png',
                    buffer: white_png_buf,
                });
                expect(res1.status).toBe(200);
                first_upload = res1.body as v1_shared_upload;
                const res2 = await post_upload({
                    user_id: owner_user.id,
                    conn_id: owner_conn_id,
                    password: user_pass,
                    file_name: 'two.png',
                    buffer: white_png_buf,
                });
                expect(res2.status).toBe(200);
                second_upload = res2.body as v1_shared_upload;
            })
            .waitForJson(
                (r) => r.type === 'update_uploads' && r.uploads.length === 2,
                { timeout: 2000 },
            )
            .sendJson(() => ({
                type: 'delete_upload',
                path: first_upload.path,
            }))
            .waitForJson(
                (r) =>
                    r.type === 'update_uploads' &&
                    r.uploads.length === 1 &&
                    r.uploads[0].path === second_upload.path,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
        // Verify thumbnail on disk was also removed when deleting first_upload
        if (first_upload.thumbnail) {
            const thumb_disk_path = path.join('.', first_upload.thumbnail);
            expect(fs.existsSync(thumb_disk_path)).toBe(false);
        }
        // Unpermitted user cannot list or delete owner's uploads
        await fx
            .connect_v1({
                email: other_user.email,
                password: user_pass,
                device: test_devices.webapp,
            })
            .sendJson({
                type: 'list_uploads',
                user_id: owner_user.id,
            })
            .waitForJson(
                (r) => r.type === 'warning',
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
        await fx
            .connect_v1({
                email: other_user.email,
                password: user_pass,
                device: test_devices.webapp,
            })
            .sendJson({
                type: 'delete_upload',
                path: second_upload.path,
            })
            .waitForJson(
                (r) => r.type === 'warning',
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });
    it('admin can list other user uploads', async () => {
        expect.hasAssertions();
        await fx.rebuttal.storage.addGroupPermission('admin', 'manageUserUploads');
        const target_user: AccountStorage = {
            id: uuidv4(),
            name: 'listtarget',
            email: 'list.target@example.com',
            password_hash: '',
            group: 'user',
        };
        const target_pass = 'ListTargetPass123!';
        const target_conn_id = uuidv4();
        tracked_user_ids.push(target_user.id);
        await fx.rebuttal.storage.createAccount(target_user, target_pass);
        let target_upload_path = '';
        await fx
            .connect_v1({
                email: target_user.email,
                password: target_pass,
                conn_id: target_conn_id,
            })
            .exec(async () => {
                const res = await post_upload({
                    user_id: target_user.id,
                    conn_id: target_conn_id,
                    password: target_pass,
                    file_name: 'user_pic.png',
                    buffer: white_png_buf,
                });
                expect(res.status).toBe(200);
                target_upload_path = (res.body as v1_shared_upload).path;
            })
            .close()
            .expectClosed();
        await fx
            .connect_v1()
            .sendJson({
                type: 'list_uploads',
                user_id: target_user.id,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'update_uploads') {
                        return false;
                    }
                    expect(r.user_id).toBe(target_user.id);
                    expect(r.uploads).toHaveLength(1);
                    expect(r.uploads[0].path).toBe(target_upload_path);
                    return true;
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });
    it('admin can delete other user uploads', async () => {
        expect.hasAssertions();
        await fx.rebuttal.storage.addGroupPermission('admin', 'manageUserUploads');
        const target_user: AccountStorage = {
            id: uuidv4(),
            name: 'deletetarget',
            email: 'delete.target@example.com',
            password_hash: '',
            group: 'user',
        };
        const target_pass = 'DeleteTargetPass123!';
        const target_conn_id = uuidv4();
        tracked_user_ids.push(target_user.id);
        await fx.rebuttal.storage.createAccount(target_user, target_pass);
        let target_upload_path = '';
        await fx
            .connect_v1({
                email: target_user.email,
                password: target_pass,
                conn_id: target_conn_id,
            })
            .exec(async () => {
                const res = await post_upload({
                    user_id: target_user.id,
                    conn_id: target_conn_id,
                    password: target_pass,
                    file_name: 'to_delete.png',
                    buffer: white_png_buf,
                });
                expect(res.status).toBe(200);
                target_upload_path = (res.body as v1_shared_upload).path;
            })
            .close()
            .expectClosed();
        await fx
            .connect_v1()
            .sendJson({
                type: 'delete_upload',
                user_id: target_user.id,
                path: target_upload_path,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'update_uploads') {
                        return false;
                    }
                    expect(r.user_id).toBe(target_user.id);
                    expect(r.uploads).toHaveLength(0);
                    return true;
                },
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });
    it('admin can set as server image from other user uploads', async () => {
        expect.hasAssertions();
        await fx.rebuttal.storage.addGroupPermission('admin', 'serverConfig');
        const contributor_user: AccountStorage = {
            id: uuidv4(),
            name: 'iconcontributor',
            email: 'icon.contributor@example.com',
            password_hash: '',
            group: 'user',
        };
        const contributor_pass = 'IconContributor123!';
        const contributor_conn_id = uuidv4();
        tracked_user_ids.push(contributor_user.id);
        await fx.rebuttal.storage.createAccount(contributor_user, contributor_pass);
        let other_user_upload_path = '';
        await fx
            .connect_v1({
                email: contributor_user.email,
                password: contributor_pass,
                conn_id: contributor_conn_id,
            })
            .exec(async () => {
                const res = await post_upload({
                    user_id: contributor_user.id,
                    conn_id: contributor_conn_id,
                    password: contributor_pass,
                    file_name: 'community_logo.png',
                    buffer: white_png_buf,
                });
                expect(res.status).toBe(200);
                other_user_upload_path = (res.body as v1_shared_upload).path;
            })
            .close()
            .expectClosed();
        await fx
            .connect_v1()
            .sendJson({
                type: 'set_server_image',
                path: other_user_upload_path,
            })
            .waitForJson(
                (r) => r.type === 'update_server' && r.img === other_user_upload_path,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });
});