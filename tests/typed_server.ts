import requestws from 'superwstest';
import { v4 as uuidv4 } from 'uuid';
import type { any_cts_packet, any_stc_packet } from '../protocol/iface/all.iface.ts';
import type { v0_shared_device } from '../protocol/iface/v0/shared.iface.ts';
import type { v1_stc_login } from '../protocol/iface/v1/server_to_client.iface.ts';
import type { v1_shared_message_real } from '../protocol/iface/v1/shared.iface.ts';
import { create_rebuttal } from '../server.ts';
import type { rebuttal } from '../types.ts';

export const test_devices = {
    desktop: {
        os: 'Linux',
        client: 'RebuttalDesktop',
        type: 'desktop' as const,
    },
    webapp: {
        os: 'Linux',
        client: 'RebuttalWebapp',
        type: 'desktop' as const,
    },
};

export interface test_fixture {
    rebuttal: rebuttal;
    admin_password: string;
    admin_user: {
        id: string;
        name: string;
        email: string;
        password_hash: string;
        group: string;
    };
    rooms: {
        voice: { id: string; name: string; type: 'voice'; position: number };
        text: { id: string; name: string; type: 'text'; position: number };
        prefilled: { id: string; name: string; type: 'text'; position: number };
    };
    connect_v1: (opts?: {
        email?: string;
        password?: string;
        conn_id?: string;
        device?: v0_shared_device;
        wait_for_ready?: boolean;
        on_login?: (pkt: v1_stc_login) => void;
    }) => ReturnType<typeof connect_test_ws>;
    teardown: () => Promise<void>;
}

export async function create_test_fixture(opts?: {
    seed_messages?: boolean;
    extra_admin_perms?: string[];
}): Promise<test_fixture> {
    const admin_password = 'IHaveThisAmazingAdminPasswordForTesting';
    const admin_user = {
        id: uuidv4(),
        name: 'testadmin',
        email: 'test.admin@example.com',
        password_hash: '',
        group: 'admin',
    };
    const rooms = {
        voice: { id: uuidv4(), name: 'voiceroom', type: 'voice' as const, position: 3 },
        text: { id: uuidv4(), name: 'testroom', type: 'text' as const, position: 2 },
        prefilled: { id: uuidv4(), name: 'fullroom', type: 'text' as const, position: 1 },
    };

    const instance = await create_rebuttal(
        {
            storage: 'json',
            port: 9000,
            servername: 'testing server',
            serverimg: 'img/server.png',
            gravatarfallback: 'monsterid',
            infinitesignup: 'user',
            plugins: [],
            test_mode: true,
        },
        './config.json',
    );

    await instance.storage.generateSignUp('user', '00000000-0000-0000-0000-000000000000');
    await instance.storage.generateSignUp('admin', '11111111-1111-1111-1111-111111111111');
    for (const perm of opts?.extra_admin_perms ?? []) {
        await instance.storage.addGroupPermission('admin', perm);
    }
    await instance.storage.createAccount(admin_user, admin_password);
    await instance.storage.createRoom(rooms.text);
    await instance.storage.createRoom(rooms.voice);
    await instance.storage.createRoom(rooms.prefilled);

    if (opts?.seed_messages) {
        for (let i = 0; i < 100; i++) {
            const message: v1_shared_message_real = {
                ref: {
                    room_id: rooms.prefilled.id,
                    idx: 0,
                },
                user_id: admin_user.id,
                text: 'Message ' + i,
                user_name: admin_user.name,
                tags: [],
                url: [],
                attachment: [],
                reply: [],
                reacts: {},
                type: null,
                img: '',
                created_at: 0,
                edited_at: null,
            };
            await instance.storage.addNewMessage(message);
        }
    }

    await new Promise<void>((resolve) => {
        instance.listen(0, 'localhost', resolve);
    });

    return {
        rebuttal: instance,
        admin_password,
        admin_user,
        rooms,
        connect_v1(client_opts) {
            const chain = connect_test_ws(instance.server)
                .expectJson((r) => r.type === 'connect' && r.protocols.includes('v1'))
                .sendJson({
                    type: 'login',
                    email: client_opts?.email ?? admin_user.email,
                    password: client_opts?.password ?? admin_password,
                    protocol: 'v1',
                    conn_id: client_opts?.conn_id ?? uuidv4(),
                    device: client_opts?.device ?? test_devices.desktop,
                });
            if (client_opts?.on_login) {
                const on_login = client_opts.on_login;
                chain.waitForJson((r) => {
                    if (r.type === 'login' && r.success) {
                        on_login(r);
                        return true;
                    }
                    return false;
                }, { timeout: 1000, label: 'v1 login' });
            }
            if (client_opts?.wait_for_ready !== false) {
                chain.waitForJson((r) => r.type === 'update_users', {
                    timeout: 1000,
                    label: 'v1 update_users',
                });
            }
            return chain;
        },
        async teardown() {
            for (const ws of [...instance.connections]) {
                ws.close();
            }
            await new Promise<void>((resolve) => {
                instance.close(() => resolve());
            });
            await instance.storage.exit();
        },
    };
}

export function connect_test_ws(server: Parameters<typeof requestws>[0]) {
    const chain = requestws(server).ws('/ipc', { rejectUnauthorized: false });
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    let active_step: Error | null = null;

    const capture_step = (caller: (...args: never[]) => unknown, description: string): Error => {
        const err = new Error(description);
        Error.captureStackTrace?.(err, caller);
        return err;
    };

    const typed = {
        then: chain.then.bind(chain),
        sendJson: (packet: any_cts_packet | (() => any_cts_packet)) => {
            if (typeof packet === 'function') {
                void chain.exec((ws) => {
                    ws.send(JSON.stringify(packet()));
                });
                return typed;
            }
            // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
            void chain.sendJson(packet as unknown as Parameters<typeof chain.sendJson>[0]);
            return typed;
        },
        sendText: (text: string) => {
            void chain.sendText(text);
            return typed;
        },
        expectJson: (fn: (reply: any_stc_packet) => boolean, opts?: { label?: string }) => {
            const step_err = capture_step(
                typed.expectJson,
                opts?.label ? `expectJson failed (${opts.label})` : `expectJson failed: ${fn.toString()}`,
            );
            void chain.expectJson((reply) => {
                active_step = step_err;
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                const ok = fn(reply as any_stc_packet);
                if (ok) {
                    active_step = null;
                }
                return ok;
            });
            return typed;
        },
        exec: (fn: () => void | Promise<void>) => {
            const step_err = capture_step(typed.exec, 'exec step failed');
            void chain.exec(async () => {
                active_step = step_err;
                await fn();
                active_step = null;
            });
            return typed;
        },
        waitForJson: (
            fn: (reply: any_stc_packet) => boolean,
            opts?: { timeout?: number; label?: string },
        ) => {
            const step_err = capture_step(
                typed.waitForJson,
                opts?.label ? `waitForJson failed (${opts.label})` : `waitForJson failed: ${fn.toString()}`,
            );
            void chain.waitForJson((reply) => {
                active_step = step_err;
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                const ok = fn(reply as any_stc_packet);
                if (ok) {
                    active_step = null;
                }
                return ok;
            }, opts);
            return typed;
        },
        waitForAllJson: (
            fns: Array<(reply: any_stc_packet) => boolean>,
            opts?: { timeout?: number; label?: string },
        ) => {
            const step_err = capture_step(
                typed.waitForAllJson,
                opts?.label
                    ? `waitForAllJson failed (${opts.label})`
                    : `waitForAllJson failed (${fns.length} predicates)`,
            );
            const remaining = new Set(fns);
            void chain.waitForJson((reply) => {
                active_step = step_err;
                // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                const packet = reply as any_stc_packet;
                for (const fn of remaining) {
                    if (fn(packet)) {
                        remaining.delete(fn);
                        break;
                    }
                }
                const done = remaining.size === 0;
                if (done) {
                    active_step = null;
                }
                return done;
            }, opts);
            return typed;
        },
        expectNoJson: (
            fn: (reply: any_stc_packet) => boolean,
            opts: { timeout?: number; label?: string } = { timeout: 100 },
        ) => {
            const step_err = capture_step(
                typed.expectNoJson,
                opts.label
                    ? `expectNoJson failed (${opts.label})`
                    : `expectNoJson failed: ${fn.toString()}`,
            );
            const timeout_ms = opts.timeout ?? 100;
            void chain.exec(async (ws) => {
                active_step = step_err;
                await new Promise<void>((resolve, reject) => {
                    const timer = setTimeout(() => {
                        ws.off('message', on_message);
                        resolve();
                    }, timeout_ms);
                    const on_message = (raw: unknown) => {
                        try {
                            const text = typeof raw === 'string' ? raw : String(raw);
                            // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                            const packet = JSON.parse(text) as any_stc_packet;
                            if (fn(packet)) {
                                clearTimeout(timer);
                                ws.off('message', on_message);
                                reject(
                                    new Error(
                                        `Expected no matching JSON packet, but received: ${JSON.stringify(packet)}`,
                                    ),
                                );
                            }
                        } catch {
                            // Ignore non-JSON frames
                        }
                    };
                    ws.on('message', on_message);
                });
                active_step = null;
            });
            return typed;
        },
        close: () => {
            void chain.close();
            return typed;
        },
        expectClosed: (code?: number) => {
            return chain.expectClosed(code);
        },
    };
    return typed;

}
