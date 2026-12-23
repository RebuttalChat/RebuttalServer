import {
    type v1_shared_message_attachment,
    type v1_shared_message_reference,
    type v1_reacts,
} from '../protocol/iface/v1/shared.iface.ts';
import { createCheckers, type Checker } from 'ts-interface-checker';
import types_iface from './types-ti.ts';
import types_v0_shared from '../protocol/iface/v0/shared.iface-ti.ts';
import types_v1_shared from '../protocol/iface/v1/shared.iface-ti.ts';

const storage_checker = createCheckers(types_iface, types_v0_shared, types_v1_shared);

export function assert_type<T>(checker: Checker, value: unknown): asserts value is T {
    checker.check(value);
}

export function parse_string_list(raw: string | null): string[] {
    const parsed: unknown = JSON.parse(raw ? raw : "[]");
    assert_type<string[]>(storage_checker.string_list, parsed);
    return parsed;
}

function assert_array_of<T>(checker: Checker, value: unknown): asserts value is T[] {
    if (!Array.isArray(value)) {
        throw new Error('Expected JSON array in storage column');
    }
    for (const item of value) {
        checker.check(item);
    }
}

export function parse_attachments(raw: string | null): v1_shared_message_attachment[] {
    const parsed: unknown = JSON.parse(raw ? raw : "[]");
    assert_array_of<v1_shared_message_attachment>(
        storage_checker.v1_shared_message_attachment,
        parsed,
    );
    return parsed;
}

export function parse_replies(raw: string | null): v1_shared_message_reference[] {
    const parsed: unknown = JSON.parse(raw ? raw : "[]");
    assert_array_of<v1_shared_message_reference>(
        storage_checker.v1_shared_message_reference,
        parsed,
    );
    return parsed;
}


export function parse_reacts(raw: string | null): v1_reacts {
    const parsed: unknown = JSON.parse(raw ? raw : "{}");
    assert_type<v1_reacts>(storage_checker.v1_reacts, parsed);
    return parsed;
}
