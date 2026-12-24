import { describe, expect, it } from 'vitest';
import { INSERT_FIELDS, unknownFields } from '../emailPlaceholders';

describe('email placeholders (one Insert field, one format)', () => {
  it('only writes canonical namespace.field tags', () => {
    for (const f of INSERT_FIELDS) {
      expect(f.tag).toMatch(/^\{\{(contact|business|sender)\.[a-z_]+( \| fallback:"[^"]*")?\}\}$/);
    }
  });
  it('accepts canonical and legacy fields', () => {
    expect(unknownFields('Hi {{contact.first_name | fallback:"there"}}, from {{sender.name}}')).toEqual([]);
    expect(unknownFields('Hi {{first_name}}')).toEqual([]);
  });
  it('flags unknown/misspelled fields so Review can block', () => {
    expect(unknownFields('Hi {{contact.frist_name}} and {{discount}}')).toEqual(['contact.frist_name', 'discount']);
  });
});
