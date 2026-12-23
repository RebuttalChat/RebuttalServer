/* eslint-disable @typescript-eslint/require-await */
import express, { type Request } from 'express';
import crypto from 'crypto';
import { type pluginInterface } from './interface.ts';
import { event, priority } from '../events.ts';
import { type rebuttal } from '../types.ts';
import { type RoomStorage } from '../storage/types.ts';
import {
    type v1_shared_custom_window,
    type v1_shared_ui_node,
} from '../protocol/iface/v1/shared.iface.ts';

const plugin_name = "webhook";
const webhook_window_prefix = 'manage-webhooks:';

interface RawBodyRequest extends Request {
    rawBody?: Buffer;
}

interface FormattedWebhookPost {
    username: string;
    text: string;
    img?: string | null;
    url?: string | null;
}

function generate_secret(): string {
    return crypto.randomBytes(32).toString('hex');
}

function safe_equal_utf8(a: string, b: string): boolean {
    const buf_a = Buffer.from(a, 'utf8');
    const buf_b = Buffer.from(b, 'utf8');
    if (buf_a.length !== buf_b.length) {
        return false;
    }
    return crypto.timingSafeEqual(buf_a, buf_b);
}

/* As soon as a user opens the window, have a secret made ready */
async function ensure_room_secret(server: rebuttal, room_id: string): Promise<string> {
    const existing = await server.storage.getPluginData(plugin_name, room_id);
    if (existing && existing.trim().length > 0) {
        return existing;
    }
    const created = generate_secret();
    await server.storage.setPluginData(plugin_name, room_id, created);
    await server.storage.getPluginData(plugin_name, room_id);

    return created;
}

/* Potential shapes of webhook payloads we've seen */
interface webhook_payload {
    [key: string]: unknown;
    action?: string;
    issue?: {
        title?: string;
        body?: string | null;
        html_url?: string;
    };
    comment?: {
        body?: string | null;
    };
    repository?: {
        full_name?: string;
        html_url?: string;
    };
    sender?: {
        login?: string;
        full_name?: string;
        avatar_url?: string;
    };
    commits?: {
        message?: string;
    }[];
    forkee?: {
        full_name?: string;
        html_url?: string;
    };
}

/* Runtime type sanity helpers */
function is_string_record(val: unknown): val is { [key: string]: string } {
    if (typeof val !== 'object' || val === null || Array.isArray(val)) {
        return false;
    }
    return Object.values(val).every((v) => typeof v === 'string');
}

function is_record(val: unknown): val is { [key: string]: unknown } {
    return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function parse_webhook_payload(body: unknown): webhook_payload | null {
    if (!is_record(body)) {
        return null;
    }
    if (typeof body.payload === 'string') {
        const parsed: unknown = JSON.parse(body.payload);
        return is_record(parsed) ? parsed : null;
    }
    return body;
}

/* Build a window per room, to avoid reuse and having to cache RoomUUID */
function build_webhook_window(
    server: rebuttal,
    room: RoomStorage,
    secret: string | null,
    status_text?: string,
): v1_shared_custom_window {
    const external_url = server.getExternalUrl('/webhook/');
    const url_nodes: v1_shared_ui_node[] = external_url
        ? [
            {
                type: 'textinput',
                id: 'webhook_url',
                label: 'Payload URL',
                value: external_url,
            },
        ]
        : [
            {
                type: 'textinput',
                id: 'webhook_url',
                label: 'Webhook Endpoint Path',
                value: '/webhook/',
            },
            {
                type: 'text',
                content:
                    'This server does not have an external domain configured. Prepend your server origin (for example, https://example.com/webhook/) in your provider.',
                style: 'caption',
            },
        ];
    const section_children: v1_shared_ui_node[] = [...url_nodes];
    if (secret) {
        section_children.push({
            type: 'textinput',
            id: 'webhook_secret',
            label: 'Webhook Secret',
            value: secret,
        });
    } else {
        section_children.push({
            type: 'text',
            content: 'Webhook disabled for this room. Click "Regenerate Secret" to enable.',
            style: 'caption',
        });
    }

    const body_children: v1_shared_ui_node[] = [...section_children];

    if (status_text) {
        body_children.push({
            type: 'text',
            content: status_text,
            style: 'caption',
        });
    }
    /* Put it all together */
    return {
        window_id: `${webhook_window_prefix}${room.id}`,
        title: `Manage Webhooks — #${room.name}`,
        width: 500,
        body: {
            type: 'vstack',
            spacing: 12,
            children: body_children,
        },
        actions: [
            {
                id: `webhook:${room.id}:regenerate`,
                label: 'Regenerate Secret',
                style: 'default',
                close_window: false,
            },
            {
                id: `webhook:${room.id}:revoke`,
                label: 'Disable',
                style: 'destructive',
                close_window: false,
            },
            {
                id: `webhook:${room.id}:test_ping`,
                label: 'Test Ping',
                style: 'default',
                close_window: false,
            },
            {
                id: `webhook:${room.id}:close`,
                label: 'Close',
                style: 'suggested',
                close_window: true,
            },
        ],

    };
}
/* The hash is not only auth, it is also the way to remember which Room it goes to */
async function resolve_room_from_request(
    server: rebuttal,
    req: RawBodyRequest,
): Promise<RoomStorage | null> {
    const all_data = await server.storage.getAllPluginData(plugin_name);
    if (!all_data) {
        return null;
    }
    /* Try a few different options */
    const xhub_sig = req.header('X-Hub-Signature-256');
    const gitlab_token = req.header('X-Gitlab-Token');
    const auth_header = req.header('Authorization');
    const bearer_token =
        auth_header && auth_header.toLowerCase().startsWith('bearer ')
            ? auth_header.slice(7).trim()
            : null;
    const direct_secret = gitlab_token ?? req.header('X-Webhook-Secret') ?? bearer_token;

    for (const [room_id, secret] of Object.entries(all_data)) {
        if (typeof secret !== 'string' || secret.length === 0) {
            continue;
        }

        let matched = false;
        if (xhub_sig && req.rawBody) {
            const expected =
                'sha256=' + crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex');
            matched = safe_equal_utf8(expected, xhub_sig);
        } else if (direct_secret) {
            matched = safe_equal_utf8(secret, direct_secret);
        }

        if (matched) {
            const room = await server.storage.getRoomByID(room_id);
            if (room && room.type === 'text') {
                return room;
            }
        }
    }
    return null;
}

function format_generic_or_chat_payload(
    body: { [key: string]: unknown },
): FormattedWebhookPost | null {
    if (typeof body.content === 'string' && body.content.trim().length > 0) {
        return {
            username: typeof body.username === 'string' ? body.username : 'Webhook',
            text: body.content,
            img: typeof body.avatar_url === 'string' ? body.avatar_url : null,
            url: typeof body.url === 'string' ? body.url : null,
        };
    }
    if (typeof body.text === 'string' && body.text.trim().length > 0) {
        const img =
            typeof body.img === 'string'
                ? body.img
                : typeof body.avatar_url === 'string'
                    ? body.avatar_url
                    : typeof body.icon_url === 'string'
                        ? body.icon_url
                        : null;
        return {
            username: typeof body.username === 'string' ? body.username : 'Webhook',
            text: body.text,
            img,
            url: typeof body.url === 'string' ? body.url : null,
        };
    }
    if (typeof body.title === 'string' && typeof body.message === 'string') {
        return {
            username: typeof body.username === 'string' ? body.username : 'Webhook',
            text: `*${body.title}*\n${body.message}`,
            img: typeof body.img === 'string' ? body.img : null,
            url: typeof body.url === 'string' ? body.url : null,
        };
    }
    return null;
}

async function post_webhook_message(
    server: rebuttal,
    room_id: string,
    opts: {
        username: string;
        text: string;
        img?: string | null;
        url?: string | null;
    },
): Promise<void> {
    const full_message = {
        ref: {
            room_id,
            idx: 0,
        },
        type: 'webhook',
        img: opts.img ?? '',
        user_name: opts.username,
        text: opts.text,
        url: opts.url ? [opts.url] : [],
        attachment: [],
        reply: [],
        reacts: {},
        user_id: null,
        tags: [],
        created_at: Date.now(),
        edited_at: null,
    };

    await server.storage.addNewMessage(full_message);
    await server.sendUpdatesMessages(room_id);
    await server.sendToRoomMembers(room_id, {
        type: 'send_message',
        message: full_message,
    });
}

type WebhookPlugin = pluginInterface & {
    server: rebuttal | null;
};

export const webhookplugin: WebhookPlugin = {
    plugin_name: 'webhook',
    server: null,

    start: async function (server: rebuttal) {
        this.server = server;
        /* Listen for serverprep - before start */
        event.listen('serverprep', priority.NORMAL, (_event) => {
            server.contextmenu.text_room.push({
                label: 'Manage Webhooks',
                permission_required: 'manageWebhooks',
                option: 'managewebhooks',
            });
            server.contextmenu.private_text_room.push({
                label: 'Manage Webhooks',
                permission_required: '',
                option: 'managewebhooks',
            });
        });
        /* Listen for users clicking a context menu item */
        event.listen('usercontextmenucallback', priority.NORMAL, (ev) => {
            // eslint-disable-next-line @typescript-eslint/naming-convention
            const { userUuid, option, value, ref } = ev;
            if (option !== 'managewebhooks') {
                return;
            }
            if (typeof userUuid !== 'string' || typeof value !== 'string') {
                return;
            }

            void (async () => {
                const room = await server.storage.getRoomByID(value);
                if (!room || room.type !== 'text') {
                    return;
                }
                const allowed =
                    room.owner !== undefined
                        ? (room.members ?? []).includes(userUuid)
                        : await server.storage.getAccountPermission(userUuid, 'manageWebhooks');
                if (!allowed) {
                    return;
                }
                const secret = await ensure_room_secret(server, room.id);
                /* From a context menu item to a window */
                server.sendTo(ref, {
                    type: 'present_custom_window',
                    window: build_webhook_window(server, room, secret),
                });
            })();
        });
        /* Listen for window button clicks (webhook:<room_id>:<action>) */
        event.listen('userwindowinputcallback', priority.NORMAL, (ev) => {
            // eslint-disable-next-line @typescript-eslint/naming-convention
            const { inputId, inputValues, userUuid, ref } = ev;
            if (typeof userUuid !== 'string' || typeof inputId !== 'string') {
                return;
            }
            if (!inputId.startsWith('webhook:')) {
                return;
            }
            const parts = inputId.split(':');
            if (parts.length !== 3) {
                return;
            }
            const room_id = parts[1];
            const action = parts[2];
            if (!room_id || !action) {
                return;
            }

            void (async () => {
                const room = await server.storage.getRoomByID(room_id);
                if (!room || room.type !== 'text') {
                    return;
                }
                const allowed =
                    room.owner !== undefined
                        ? (room.members ?? []).includes(userUuid)
                        : await server.storage.getAccountPermission(userUuid, 'manageWebhooks');
                if (!allowed) {
                    return;
                }

                switch (action) {

                    case 'regenerate': {
                        const next_secret = generate_secret();
                        await server.storage.setPluginData(plugin_name, room.id, next_secret);
                        server.sendTo(ref, {
                            type: 'present_custom_window',
                            window: build_webhook_window(
                                server,
                                room,
                                next_secret,
                                'Generated a new webhook secret. Previous secret is now invalid.',
                            ),
                        });
                        break;
                    }
                    case 'revoke': {
                        await server.storage.deletePluginData(plugin_name, room.id);
                        server.sendTo(ref, {
                            type: 'present_custom_window',
                            window: build_webhook_window(
                                server,
                                room,
                                null,
                                'Webhook disabled for this room.',
                            ),
                        });
                        break;
                    }
                    case 'test_ping': {
                        const current_secret = await server.storage.getPluginData(
                            plugin_name,
                            room.id,
                        );
                        const inputs = is_string_record(inputValues) ? inputValues : {};
                        const sender_name = inputs['webhook_url']
                            ? `Webhook (${inputs['webhook_url']})`
                            : 'Webhook Test';
                        await post_webhook_message(server, room.id, {
                            username: sender_name,
                            text: 'Webhook test ping received.',
                        });
                        server.sendTo(ref, {
                            type: 'present_custom_window',
                            window: build_webhook_window(
                                server,
                                room,
                                current_secret,
                                'Test ping message posted to room.',
                            ),
                        });
                        break;
                    }
                    default:
                        break;
                }
            })();
        });

        console.log('Webhook started');
        /* claim /webhook/ on main HTTPs server to receive messages */
        server.app.use(
            '/webhook/',
            express.json({
                verify: (req: RawBodyRequest, _res, buf) => {
                    req.rawBody = buf;
                },
            }),
        );
        server.app.use(
            '/webhook/',
            express.urlencoded({
                extended: true,
                verify: (req: RawBodyRequest, _res, buf) => {
                    req.rawBody = buf;
                },
            }),
        );
        server.app.post('/webhook/', async (req: RawBodyRequest, res) => {
            const room = await resolve_room_from_request(server, req);
            if (!room) {
                console.log('Webhook payload rejected');
                res.status(404).end();
                return;
            }

            const payload = parse_webhook_payload(req.body);
            if (!payload) {
                res.status(400).end();
                return;
            }

            const sender_login = payload.sender?.login ?? 'GitHub';
            const sender_avatar = payload.sender?.avatar_url ?? null;
            const repo_name = payload.repository?.full_name ?? 'repository';
            const repo_url = payload.repository?.html_url ?? null;
            const issue_title = payload.issue?.title ?? 'Untitled';
            const issue_url = payload.issue?.html_url ?? repo_url;

            if (typeof payload.action === 'string') {
                switch (payload.action) {
                    case 'opened': {
                        let m = `Opened Issue : '${issue_title}' in ${repo_name}`;
                        if (payload.issue?.body) {
                            m += `  \n${payload.issue.body}`;
                        }
                        await post_webhook_message(server, room.id, {
                            img: sender_avatar,
                            username: sender_login,
                            text: m,
                            url: issue_url,
                        });
                        break;
                    }
                    case 'labeled': {
                        await post_webhook_message(server, room.id, {
                            img: sender_avatar,
                            username: sender_login,
                            text: `Changed labels on issue : '${issue_title}' in ${repo_name}`,
                            url: issue_url,
                        });
                        break;
                    }
                    case 'created': {
                        let m = `Commented on issue : '${issue_title}' in ${repo_name}`;
                        if (payload.comment?.body) {
                            m += `  \n${payload.comment.body.replace(/\r\n/g, '  \n')}`;
                        }
                        await post_webhook_message(server, room.id, {
                            img: sender_avatar,
                            username: sender_login,
                            text: m,
                            url: issue_url,
                        });
                        break;
                    }
                    case 'edited': {
                        await post_webhook_message(server, room.id, {
                            img: sender_avatar,
                            username: sender_login,
                            text: `Edited comment on issue : '${issue_title}' in ${repo_name}`,
                            url: issue_url,
                        });
                        break;
                    }
                    case 'deleted': {
                        await post_webhook_message(server, room.id, {
                            img: sender_avatar,
                            username: sender_login,
                            text: `Deleted comment on issue : '${issue_title}' in ${repo_name}`,
                            url: issue_url,
                        });
                        break;
                    }
                    case 'started': {
                        await post_webhook_message(server, room.id, {
                            img: sender_avatar,
                            username: sender_login,
                            text: `Starred ${repo_name}`,
                            url: repo_url,
                        });
                        break;
                    }
                    case 'closed': {
                        await post_webhook_message(server, room.id, {
                            img: sender_avatar,
                            username: sender_login,
                            text: `Closed '${issue_title}' on ${repo_name}`,
                            url: issue_url,
                        });
                        break;
                    }
                    default:
                        console.log('[webhook] unhandled action:', payload.action);
                        break;
                }
            } else if (Array.isArray(payload.commits)) {
                let m = `Pushed commits to ${repo_name}`;
                for (const commit of payload.commits) {
                    if (commit.message) {
                        m += `\n\`\`\`\n${commit.message}\n\`\`\``;
                    }
                }
                await post_webhook_message(server, room.id, {
                    img: sender_avatar,
                    username: sender_login,
                    text: m,
                    url: repo_url,
                });
            } else if (payload.forkee) {
                const fork_name = payload.forkee.full_name ?? 'fork';
                await post_webhook_message(server, room.id, {
                    img: sender_avatar,
                    username: payload.sender?.full_name ?? sender_login,
                    text: `Project ${fork_name} forked from ${repo_name}`,
                    url: payload.forkee.html_url ?? repo_url,
                });
            } else {
                const generic_post = format_generic_or_chat_payload(payload);
                if (generic_post) {
                    await post_webhook_message(server, room.id, generic_post);
                } else {
                    console.log('[webhook] unhandled payload:', payload);
                }
            }

            res.status(200).end();
        });
    },
};

export default webhookplugin;
