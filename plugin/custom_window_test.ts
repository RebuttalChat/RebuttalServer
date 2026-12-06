/* eslint-disable @typescript-eslint/require-await */
import { type pluginInterface } from './interface.ts';
import { event, priority } from '../events.ts';
import { type rebuttal } from '../types.ts';
import { type v1_shared_custom_window } from '../protocol/iface/v1/shared.iface.ts';

const window_id_const = 'test-activity-window';

function build_test_window(last_action: string): v1_shared_custom_window {
    return {
        window_id: window_id_const,
        title: 'Custom Window Test Plugin',
        width: 440,
        body: {
            type: 'vstack',
            spacing: 10,
            children: [
                {
                    type: 'section',
                    title: 'Recent Activity',
                    description: 'Updates automatically on auth, room join, and room leave',
                    children: [
                        {
                            type: 'text',
                            content: `Last event: ${last_action}`,
                            style: 'body',
                        },
                    ],
                },
                {
                    type: 'textinput',
                    id: 'note_input',
                    label: 'Test Note',
                    placeholder: 'Type something and click Submit...',
                    trigger: 'submit',
                },
            ],
        },
        actions: [
            {
                id: 'btn_cancel',
                label: 'Cancel',
                style: 'default',
                close_window: true,
            },
            {
                id: 'btn_submit',
                label: 'Submit',
                style: 'suggested',
                close_window: true,
            },
        ],
    };
}

function is_string_record(val: unknown): val is { [key: string]: string } {
    if (typeof val !== 'object' || val === null || Array.isArray(val)) {
        return false;
    }
    return Object.values(val).every((v) => typeof v === 'string');
}

export const custom_window_test_plugin: pluginInterface = {
    plugin_name: 'custom_window_test',

    start: async function (server: rebuttal) {
        const present_to_user = (user_uuid: unknown, action_text: string) => {
            if (typeof user_uuid !== 'string' || user_uuid.length === 0) {
                console.log(
                    `[custom_window_test] skipping present_to_user (no userUuid) for: ${action_text}`,
                );
                return;
            }
            console.log(
                `[custom_window_test] presenting window to user=${user_uuid}: ${action_text}`,
            );
            server.sendToID(user_uuid, {
                type: 'present_custom_window',
                window: build_test_window(action_text),
            });
        };

        event.listen('userauth', priority.MONITOR, (ev) => {
            const user_uuid = ev.userUuid;
            const name = typeof ev.userName === 'string' ? ev.userName : 'User';
            setImmediate(() => {
                present_to_user(user_uuid, `Authenticated (${name})`);
            });
        });

        event.listen('userjoinroom', priority.MONITOR, (ev) => {
            const room_id =
                typeof ev.roomUuid === 'string' ? ev.roomUuid : 'unknown room';
            present_to_user(ev.userUuid, `Joined room ${room_id}`);
        });

        event.listen('userleaveroom', priority.MONITOR, (ev) => {
            const room_id =
                typeof ev.roomUuid === 'string' ? ev.roomUuid : 'unknown room';
            present_to_user(ev.userUuid, `Left room ${room_id}`);
        });

        event.listen('userwindowinputcallback', priority.NORMAL, (ev) => {
            // eslint-disable-next-line @typescript-eslint/naming-convention
            const { inputId, value, inputValues, userUuid } = ev;
            if (inputId === 'btn_submit') {
                const inputs = is_string_record(inputValues) ? inputValues : {};
                console.log(
                    `[custom_window_test] SUBMITTED by user=${String(userUuid)} note="${inputs['note_input'] ?? ''}" allinputs=`,
                    inputs,
                );
            } else if (inputId === 'btn_cancel') {
                console.log(
                    `[custom_window_test] CANCELLED by user=${String(userUuid)} value=${String(value)}`,
                );
            }
        });

        console.log('Custom window test plugin started');
    },
};

export default custom_window_test_plugin;
