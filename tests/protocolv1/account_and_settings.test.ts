import {
    connect_test_ws,
    create_test_fixture,
    test_devices,
    type test_fixture,
} from './../typed_server.ts';
import iconv_lite from 'iconv-lite';
import { expect } from '@jest/globals';
import { v4 as uuidv4 } from 'uuid';
import { AccountStorage } from '../../storage/types.ts';
import { generate_totp_code, generate_totp_secret } from '../../totp.ts';

iconv_lite.encodingExists('foo');

describe('protocol v1 account handling', () => {
    let fx!: test_fixture;
    let rebuttal!: test_fixture['rebuttal'];
    const device1 = test_devices.desktop;
    const device2 = test_devices.webapp;
    let admin_password = '';

    beforeEach(async () => {
        fx = await create_test_fixture();
        rebuttal = fx.rebuttal;
        admin_password = fx.admin_password;
    });

    afterEach(async () => {
        await fx.teardown();
    });

    it('enrolls and disables 2FA and revokes trusted devices over v1', async () => {
        expect.hasAssertions();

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
                conn_id: secondary_conn,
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
            .sendJson(() => {
                expect(enrolled_secret.length).toBeGreaterThan(10);
                return {
                    type: 'confirm_two_factor_setup',
                    code: generate_totp_code(enrolled_secret),
                };
            })
            .waitForJson(
                (r) => r.type === 'two_factor_status' && r.enabled === true,
                { timeout: 1000 },
            )
            .sendJson(() => ({
                type: 'disable_two_factor',
                password: twofa_pass,
                code: generate_totp_code(enrolled_secret),
            }))

            .waitForJson(
                (r) => r.type === 'two_factor_status' && r.enabled === false,
                { timeout: 1000 },
            )
            .exec(async () => {
                await connect_test_ws(rebuttal.server)
                    .expectJson((r) => r.type === 'connect')
                    .sendJson({
                        type: 'login',
                        email: twofa_user.email,
                        password: twofa_pass,
                        protocol: 'v1',
                        conn_id: primary_conn,
                        device: device1,
                    })
                    .waitForJson(
                        (r) =>
                            r.type === 'update_devices' &&
                            r.devices.some((d) => d.conn_id === secondary_conn),
                        { timeout: 1000 },
                    )
                    .sendJson({
                        type: 'revoke_device',
                        conn_id: secondary_conn,
                    })
                    .waitForJson(
                        (r) =>
                            r.type === 'update_devices' &&
                            !r.devices.some((d) => d.conn_id === secondary_conn),
                        { timeout: 1000 },
                    )
                    .close()
                    .expectClosed();
            })
            .expectClosed();

        expect(enrolled_secret.length).toBeGreaterThan(10);

    });
    it('updates settings', async () => {
        expect.assertions(0);
        await rebuttal.storage.addGroupPermission('admin', 'serverConfig');

        await connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => r.type === 'server_config', { timeout: 1000 })
            .sendJson({ type: 'set_server_name', name: 'Renamed Server' })
            .waitForJson(
                (r) => r.type === 'update_server' && r.name === 'Renamed Server',
                { timeout: 1000 },
            )
            .sendJson({ type: 'set_gravatar_fallback', gravatar_fallback: 'identicon' })
            .waitForJson(
                (r) =>
                    r.type === 'server_config' &&
                    r.config.gravatar_fallback === 'identicon',
                { timeout: 1000 },
            )
            .sendJson({ type: 'set_infinite_signup', group_name: null })
            .waitForJson(
                (r) =>
                    r.type === 'server_config' &&
                    r.config.infinite_signup === null,
                { timeout: 1000 },
            )
            .sendJson({
                type: 'set_external_address',
                external_domain: 'https://example.com',
                external_port: 8443,
            })
            .waitForJson(
                (r) =>
                    r.type === 'server_config' &&
                    r.config.external_domain === 'https://example.com' &&
                    r.config.external_port === 8443,
                { timeout: 1000 },
            )
            .sendJson({
                type: 'set_plugin_enabled',
                plugin_name: 'webhook',
                enabled: true,
            })
            .waitForJson(
                (r) =>
                    r.type === 'server_config' &&
                    r.config.plugins.includes('webhook') &&
                    r.config.restart_required === true,
                { timeout: 1000 },
            )
            .sendJson({
                type: 'set_plugin_enabled',
                plugin_name: 'webhook',
                enabled: false,
            })
            .waitForJson(
                (r) =>
                    r.type === 'server_config' &&
                    !r.config.plugins.includes('webhook') &&
                    r.config.restart_required === true,
                { timeout: 1000 },
            )
            .sendJson({ type: 'set_storage', storage: 'sqlite' })
            .waitForJson(
                (r) =>
                    r.type === 'server_config' &&
                    r.config.storage === 'sqlite' &&
                    r.config.restart_required === true,
                { timeout: 1000 },
            )
            .close()
            .expectClosed();
    });


    it('changes password and requires the new password on subsequent logins', async () => {
        expect.assertions(0);

        const pw_user: AccountStorage = {
            id: uuidv4(),
            name: 'pwchanger',
            email: 'pwchanger@example.com',
            password_hash: '',
            group: 'user',
        };
        const old_pass = 'OldPassword123!';
        const new_pass = 'NewPassword456!';
        await rebuttal.storage.createAccount(pw_user, old_pass);

        // Wrong old_password should not change the password
        await connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: pw_user.email,
                password: old_pass,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => r.type === 'update_users', { timeout: 1000 })
            .sendJson({
                type: 'change_password',
                old_password: 'WrongPassword!',
                new_password: new_pass,
            })

            .exec(async () => { // Give it a chance to be saved, in case it did so incorrectly
                await new Promise((r) => setTimeout(r, 150));
            })
            .close()
            .expectClosed();

        // Valid old_password updates password; verify old_pass fails and new_pass succeeds
        await connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: pw_user.email,
                password: old_pass,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => r.type === 'update_users', { timeout: 1000 })
            .sendJson({
                type: 'change_password',
                old_password: old_pass,
                new_password: new_pass,
            })
            .exec(async () => { // Give it a chance to save
                await new Promise((r) => setTimeout(r, 150));
            })
            .close()
            .expectClosed();

        await connect_test_ws(rebuttal.server) // Old password fails
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: pw_user.email,
                password: old_pass,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .expectJson((r) => r.type === 'error')
            .expectClosed();

        await connect_test_ws(rebuttal.server) // New password success
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: pw_user.email,
                password: new_pass,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .expectJson((r) => r.type === 'login' && r.success === true)
            .close()
            .expectClosed();
    });

    it('requires a valid OTP code to change password or delete account when 2FA is enabled', async () => {
        expect.assertions(0);

        const secret = generate_totp_secret();
        const secure_user: AccountStorage = {
            id: uuidv4(),
            name: 'secureuser',
            email: 'secureuser@example.com',
            password_hash: '',
            group: 'user',
            two_factor_secret: secret,
        };
        const pass1 = 'SecurePass111!';
        const pass2 = 'SecurePass222!';
        await rebuttal.storage.createAccount(secure_user, pass1);

        // Missing/invalid OTP code must not change password or delete account
        await connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: secure_user.email,
                password: pass1,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .expectJson((r) => r.type === 'login_challenge' && r.reason === 'two_factor_required')
            .sendJson({
                type: 'login_two_factor',
                code: generate_totp_code(secret),
            })
            .waitForJson((r) => r.type === 'update_users', { timeout: 1000 })
            .sendJson({
                type: 'change_password',
                old_password: pass1,
                new_password: pass2,
                code: '000000',
            })
            .exec(async () => {
                await new Promise((r) => setTimeout(r, 150));
            })
            .sendJson({
                type: 'delete_account',
                password: pass1,
                code: '000000',
            })
            .exec(async () => {
                await new Promise((r) => setTimeout(r, 150));
            })
            .close()
            .expectClosed();

        // Valid OTP code changes password
        await connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: secure_user.email,
                password: pass1,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .expectJson((r) => r.type === 'login_challenge' && r.reason === 'two_factor_required')
            .sendJson({
                type: 'login_two_factor',
                code: generate_totp_code(secret),
            })
            .waitForJson((r) => r.type === 'update_users', { timeout: 1000 })
            .sendJson({
                type: 'change_password',
                old_password: pass1,
                new_password: pass2,
                code: generate_totp_code(secret),
            })
            .exec(async () => {
                await new Promise((r) => setTimeout(r, 300));
            })
            .close()
            .expectClosed();

        // Log in with the new password + OTP code, then delete the account
        await connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: secure_user.email,
                password: pass2,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .expectJson((r) => r.type === 'login_challenge' && r.reason === 'two_factor_required')
            .sendJson({
                type: 'login_two_factor',
                code: generate_totp_code(secret),
            })
            .waitForJson((r) => r.type === 'update_users', { timeout: 1000 })
            .sendJson({
                type: 'delete_account',
                password: pass2,
                code: generate_totp_code(secret),
            })
            .expectClosed();


        // Deleted account can no longer log in
        await connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: secure_user.email,
                password: pass2,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .expectJson((r) => r.type === 'error')
            .expectClosed();
    });

    it('deletes own account without 2FA and removes user from active user_list', async () => {
        expect.assertions(0);

        const doomed_user: AccountStorage = {
            id: uuidv4(),
            name: 'doomedself',
            email: 'doomedself@example.com',
            password_hash: '',
            group: 'user',
        };
        const doomed_pass = 'DoomedPass123!';
        await rebuttal.storage.createAccount(doomed_user, doomed_pass);

        const admin_ws = connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: 'test.admin@example.com',
                password: admin_password,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device1,
            })
            .waitForJson((r) => r.type === 'update_users', { timeout: 1000 });

        const doomed_ws = connect_test_ws(rebuttal.server)
            .expectJson((r) => r.type === 'connect')
            .sendJson({
                type: 'login',
                email: doomed_user.email,
                password: doomed_pass,
                protocol: 'v1',
                conn_id: uuidv4(),
                device: device2,
            })
            .waitForJson((r) => r.type === 'update_users', { timeout: 1000 })
            .sendJson({
                type: 'delete_account',
                password: doomed_pass,
            })
            .expectClosed();

        await Promise.all([
            doomed_ws,
            admin_ws
                .waitForJson(
                    (r) =>
                        r.type === 'update_users' &&
                        !r.user_list.some((u) => u.id === doomed_user.id),
                    { timeout: 1000 },
                )
                .close()
                .expectClosed(),
        ]);
    });
});