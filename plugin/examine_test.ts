/* eslint-disable @typescript-eslint/require-await */
import { type pluginInterface } from './interface.ts';
import { event, priority } from '../events.ts';
import { type rebuttal, type rebuttalSocket } from '../types.ts';
import {
    type v1_shared_custom_window,
    type v1_shared_ui_node,
} from '../protocol/iface/v1/shared.iface.ts';

const examine_window_id = 'examine-inspector-window';

/* An example plugin which adds context menu items to "examine" items on the server. */

/* Creates a window to send to client */
function build_examine_window(
    title: string,
    summary: string,
    fields: { label: string; value: string }[],
): v1_shared_custom_window {
    /* List of examined properties */
    const field_nodes: v1_shared_ui_node[] = fields.map((f) => ({
        type: 'text',
        content: `${f.label}: ${f.value}`,
        style: 'monospace',
    }));

    /* We're using only one windowid,that way when we send the window with new contents the client knows to update it in place */
    return {
        window_id: examine_window_id,
        title,
        width: 480,
        body: {
            type: 'vstack',
            spacing: 10,
            children: [
                {
                    type: 'section',
                    title: 'Target Summary',
                    description: summary,
                    children:
                        field_nodes.length > 0
                            ? field_nodes
                            : [
                                {
                                    type: 'text',
                                    content: 'Nothing interesting happens.',
                                    style: 'caption',
                                },
                            ],
                },
            ],
        },
        actions: [
            {
                id: 'btn_examine_close',
                label: 'Close',
                style: 'default',
                close_window: true,
            },
        ],
    };
}

export const examine_test_plugin: pluginInterface = {
    plugin_name: 'examine_test',

    start: async function (server: rebuttal) {
        /* event `serverprep` is called during server setup. Best time to insert our context menu options */
        event.listen('serverprep', priority.NORMAL, (_ev) => {
            server.contextmenu.user.push({
                label: 'Examine User',
                permission_required: 'examineTarget',
                option: 'examine_target',
            });
            server.contextmenu.text_room.push({
                label: 'Examine Text Room',
                permission_required: 'examineTarget',
                option: 'examine_target',
            });
            server.contextmenu.voice_room.push({
                label: 'Examine Voice Room',
                permission_required: 'examineTarget',
                option: 'examine_target',
            });
            server.contextmenu.private_text_room.push({
                label: 'Examine Private Text Room',
                permission_required: 'examineTarget',
                option: 'examine_target',
            });
            server.contextmenu.private_voice_room.push({
                label: 'Examine Private Voice Room',
                permission_required: 'examineTarget',
                option: 'examine_target',
            });
            server.contextmenu.message.push({
                label: 'Examine Message',
                permission_required: 'examineTarget',
                option: 'examine_target',
            });
        });


        /* A custom context menu item has been selected. */
        event.listen('usercontextmenucallback', priority.NORMAL, (ev) => {
            // eslint-disable-next-line @typescript-eslint/naming-convention
            const { context, option, value, ref } = ev;
            if (option !== 'examine_target') {
                return;
            }
            if (typeof value !== 'string') {
                return;
            }

            void (async () => {
                const ctx = typeof context === 'string' ? context : 'unknown';
                const active_conns = Object.values<rebuttalSocket>(server.connections);

                if (ctx === 'user') {
                    const account = await server.storage.getAccountByID(value);
                    const user_conns = active_conns.filter((c) => c.id === value);
                    const perms = account
                        ? await server.storage.getGroupPermissionList(account.group)
                        : [];

                    const fields = account
                        ? [
                            { label: 'User UUID', value: account.id },
                            { label: 'Name', value: account.name },
                            { label: 'Group', value: account.group },
                            {
                                label: 'Group Permissions',
                                value: perms.length > 0 ? perms.join(', ') : '(none)',
                            },
                            {
                                label: 'Active Sessions',
                                value: String(user_conns.length),
                            },
                            {
                                label: 'Current Room',
                                value:
                                    user_conns.find((c) => c.current_room)?.current_room ??
                                    'None',
                            },
                            { label: 'Hidden', value: String(account.hidden) },
                        ]
                        : [{ label: 'User UUID', value }];

                    server.presentCustomWindow(
                        ref,
                        build_examine_window(
                            `Examine User: ${account ? account.name : value}`,
                            `Inspected via "${ctx}" context menu`,
                            fields,
                        ),
                    );

                } else if (
                    ctx === 'text_room' ||
                    ctx === 'voice_room' ||
                    ctx === 'private_text_room' ||
                    ctx === 'private_voice_room'
                ) {
                    const room = await server.storage.getRoomByID(value);
                    const newest_seg =
                        room && room.type === 'text'
                            ? await server.storage.getTextRoomNewestSegment(room.id)
                            : null;
                    const last_idx =
                        room && room.type === 'text'
                            ? await server.storage.getLastMessageIdx(room.id)
                            : null;
                    const fields = room
                        ? [
                            { label: 'Room UUID', value: room.id },
                            { label: 'Name', value: room.name },
                            { label: 'Type', value: room.type },
                            { label: 'Owner', value: room.owner ?? '(public)' },
                            {
                                label: 'Members',
                                value: room.members ? room.members.join(', ') : '(all)',
                            },
                            { label: 'Menu Context', value: ctx },
                            {
                                label: 'Newest Segment',
                                value:
                                    newest_seg !== null ? String(newest_seg) : 'N/A',
                            },
                            {
                                label: 'Last Message Idx',
                                value: last_idx !== null ? String(last_idx) : 'N/A',
                            },
                        ]
                        : [{ label: 'Room UUID', value }];

                    server.presentCustomWindow(
                        ref,
                        build_examine_window(
                            `Examine Room: ${room ? room.name : value}`,
                            `Inspected via "${ctx}" context menu`,
                            fields,
                        ),
                    );


                } else if (ctx === 'message') {
                    const sep = value.indexOf(':');
                    const room_id = sep >= 0 ? value.slice(0, sep) : '';
                    const msg_idx = sep >= 0 ? Number(value.slice(sep + 1)) : NaN;
                    const msg =
                        room_id && Number.isFinite(msg_idx)
                            ? await server.storage.getMessage(room_id, msg_idx)
                            : null;

                    const fields = msg
                        ? [
                            { label: 'Room UUID', value: msg.ref.room_id },
                            { label: 'Message Index', value: String(msg.ref.idx) },
                            { label: 'Author UUID', value: String(msg.user_id) },
                            { label: 'Author Name', value: msg.user_name || '(none)' },
                            { label: 'Type', value: msg.type ?? 'chat' },
                            { label: 'Text', value: msg.text },
                            { label: 'Image', value: msg.img || '(none)' },
                            {
                                label: 'URLs',
                                value:
                                    msg.url.length > 0 ? msg.url.join(', ') : '(none)',
                            },
                            {
                                label: 'Attachments',
                                value:
                                    msg.attachment.length > 0
                                        ? msg.attachment.map((a) => `${a.type}:${a.url}`).join(', ')
                                        : '(none)',
                            },
                            {
                                label: 'Replies',
                                value:
                                    msg.reply.length > 0
                                        ? msg.reply.map((r) => `${r.room_id}:${r.idx}`).join(', ')
                                        : '(none)',
                            },
                            {
                                label: 'Reacts',
                                value:
                                    Object.keys(msg.reacts).length > 0
                                        ? JSON.stringify(msg.reacts)
                                        : '(none)',
                            },
                            { label: 'Created At', value: String(msg.created_at) },
                            { label: 'Edited At', value: String(msg.edited_at ?? 'null') },
                            {
                                label: 'Tags',
                                value:
                                    msg.tags.length > 0 ? msg.tags.join(', ') : '(none)',
                            },
                        ]
                        : [{ label: 'Raw Value', value }];

                    server.presentCustomWindow(
                        ref,
                        build_examine_window(
                            `Examine Message: ${msg ? msg.ref.idx : value}`,
                            `Inspected via "${ctx}" context menu`,
                            fields,
                        ),
                    );

                }
            })();
        });

        console.log('Examine test plugin started');
    },
};

export default examine_test_plugin;
