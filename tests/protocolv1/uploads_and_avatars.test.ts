import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { expect } from '@jest/globals';
import iconv_lite from 'iconv-lite';
import {
    create_test_fixture,
    test_devices,
    type test_fixture,
} from './../typed_server.ts';
import type { AccountStorage } from '../../storage/types.ts';
import type { v1_shared_user } from '../../protocol/iface/v1/shared.iface.ts';

iconv_lite.encodingExists('foo');

describe('protocol v1 uploads', () => {
    let fx!: test_fixture;
    const tracked_user_ids: string[] = [];
    const white_png_b64 = fs.readFileSync('./tests/white.b64').toString().trim();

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

    it('uploads a valid image and lists user uploads', async () => {
        expect.hasAssertions();
        let uploaded_path = '';

        await fx
            .connect_v1()
            .sendJson({
                type: 'upload',
                req_id: 'upload-1',
                file_name: '../evil/avatar.png',
                raw_file: white_png_b64,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'upload_receipt') {
                        return false;
                    }
                    expect(r.req_id).toBe('upload-1');
                    expect(r.upload).toBeDefined();
                    expect(r.upload?.file_name).toMatch(/_avatar\.png$/);
                    expect(r.upload?.size).toBeGreaterThan(0);
                    uploaded_path = r.upload?.path ?? '';
                    return true;
                },
                { timeout: 1000 },
            )
            .waitForJson(
                (r) => {
                    if (r.type !== 'update_uploads') {
                        return false;
                    }
                    expect(r.user_id).toBe(fx.admin_user.id);
                    expect(r.uploads).toHaveLength(1);
                    expect(r.uploads[0].path).toBe(uploaded_path);
                    return true;
                },
                { timeout: 1000 },
            )
            .sendJson({ type: 'list_uploads' })
            .waitForJson(
                (r) =>
                    r.type === 'update_uploads' &&
                    r.user_id === fx.admin_user.id &&
                    r.uploads.length === 1 &&
                    r.uploads[0].path === uploaded_path,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('rejects malformed base64 and non-image uploads', async () => {
        expect.assertions(0);

        await fx
            .connect_v1()
            .sendJson({
                type: 'upload',
                req_id: 'bad-b64',
                file_name: 'broken.png',
                raw_file: '%%%not-valid-base64%%%',
            })
            .waitForJson(
                (r) => r.type === 'warning' && r.req_id === 'bad-b64',
                { timeout: 1000 },
            )
            .waitForJson(
                (r) => r.type === 'upload_receipt' && r.req_id === 'bad-b64' && r.upload === undefined,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

        await fx
            .connect_v1()
            .sendJson({
                type: 'upload',
                req_id: 'bad-img',
                file_name: 'notes.txt',
                raw_file: Buffer.from('plain text payload, not an image').toString('base64'),
            })
            .waitForJson(
                (r) => r.type === 'warning' && r.req_id === 'bad-img',
                { timeout: 1000 },
            )
            .waitForJson(
                (r) => r.type === 'upload_receipt' && r.req_id === 'bad-img' && r.upload === undefined,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });

    it('sets and unsets user avatar using an owned upload', async () => {
        expect.hasAssertions();
        let uploaded_path = '';

        await fx
            .connect_v1()
            .sendJson({
                type: 'upload',
                req_id: 'avatar-upload',
                file_name: 'my_avatar.png',
                raw_file: white_png_b64,
            })
            .waitForJson(
                (r) => {
                    if (r.type === 'upload_receipt' && r.req_id === 'avatar-upload' && r.upload) {
                        uploaded_path = r.upload.path;
                        return true;
                    }
                    return false;
                },
                { timeout: 1000 },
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
                    expect(me.avatar).toContain('gravatar.com/avatar/');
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


    it('sets and unsets server image when permitted and denies unpermitted users', async () => {
        expect.assertions(0);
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

        let uploaded_path = '';
        await fx
            .connect_v1()
            .sendJson({
                type: 'upload',
                req_id: 'server-icon-upload',
                file_name: 'server_icon.png',
                raw_file: white_png_b64,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'upload_receipt' || r.req_id !== 'server-icon-upload' || !r.upload) {
                        return false;
                    }
                    uploaded_path = r.upload.path;
                    return true;
                },
                { timeout: 1000 },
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

    it('deletes own uploads and enforces manageUserUploads for other users uploads', async () => {
        expect.assertions(0);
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

        let first_path = '';
        let second_path = '';

        await fx
            .connect_v1({ email: owner_user.email, password: user_pass })
            .sendJson({
                type: 'upload',
                req_id: 'owner-upload-1',
                file_name: 'one.png',
                raw_file: white_png_b64,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'upload_receipt' || r.req_id !== 'owner-upload-1' || !r.upload) {
                        return false;
                    }
                    first_path = r.upload.path;
                    return true;
                },
                { timeout: 1000 },
            )
            .sendJson({
                type: 'upload',
                req_id: 'owner-upload-2',
                file_name: 'two.png',
                raw_file: white_png_b64,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'upload_receipt' || r.req_id !== 'owner-upload-2' || !r.upload) {
                        return false;
                    }
                    second_path = r.upload.path;
                    return true;
                },
                { timeout: 1000 },
            )
            .sendJson(() => ({
                type: 'delete_upload',
                path: first_path,
            }))
            .waitForJson(
                (r) =>
                    r.type === 'update_uploads' &&
                    r.uploads.length === 1 &&
                    r.uploads[0].path === second_path,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();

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
                path: second_path,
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
        tracked_user_ids.push(target_user.id);
        await fx.rebuttal.storage.createAccount(target_user, target_pass);

        let target_upload_path = '';

        await fx
            .connect_v1({ email: target_user.email, password: target_pass })
            .sendJson({
                type: 'upload',
                req_id: 'target-upload-list',
                file_name: 'user_pic.png',
                raw_file: white_png_b64,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'upload_receipt' || r.req_id !== 'target-upload-list' || !r.upload) {
                        return false;
                    }
                    target_upload_path = r.upload.path;
                    return true;
                },
                { timeout: 1000 },
            )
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
        tracked_user_ids.push(target_user.id);
        await fx.rebuttal.storage.createAccount(target_user, target_pass);

        let target_upload_path = '';

        await fx
            .connect_v1({ email: target_user.email, password: target_pass })
            .sendJson({
                type: 'upload',
                req_id: 'target-upload-del',
                file_name: 'to_delete.png',
                raw_file: white_png_b64,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'upload_receipt' || r.req_id !== 'target-upload-del' || !r.upload) {
                        return false;
                    }
                    target_upload_path = r.upload.path;
                    return true;
                },
                { timeout: 1000 },
            )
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
        expect.assertions(0);
        await fx.rebuttal.storage.addGroupPermission('admin', 'serverConfig');

        const contributor_user: AccountStorage = {
            id: uuidv4(),
            name: 'iconcontributor',
            email: 'icon.contributor@example.com',
            password_hash: '',
            group: 'user',
        };
        const contributor_pass = 'IconContributor123!';
        tracked_user_ids.push(contributor_user.id);
        await fx.rebuttal.storage.createAccount(contributor_user, contributor_pass);

        let other_user_upload_path = '';

        await fx
            .connect_v1({ email: contributor_user.email, password: contributor_pass })
            .sendJson({
                type: 'upload',
                req_id: 'contributor-upload',
                file_name: 'community_logo.png',
                raw_file: white_png_b64,
            })
            .waitForJson(
                (r) => {
                    if (r.type !== 'upload_receipt' || r.req_id !== 'contributor-upload' || !r.upload) {
                        return false;
                    }
                    other_user_upload_path = r.upload.path;
                    return true;
                },
                { timeout: 1000 },
            )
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