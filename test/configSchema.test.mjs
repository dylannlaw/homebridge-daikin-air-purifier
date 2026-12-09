import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const schema = JSON.parse(readFileSync(new URL('../config.schema.json', import.meta.url), 'utf8'));
const { properties } = schema.schema;

// The secrets AGENTS.md names that the user types into the settings form.
const SECRET_FIELDS = ['password', 'clientSecret', 'terminalId', 'code', 'refreshToken'];

describe('config.schema.json', () => {
  for (const key of SECRET_FIELDS) {
    test(`masks ${key} in the Homebridge settings form`, () => {
      assert.ok(properties[key], `${key} is in the schema`);
      assert.equal(properties[key]['x-schema-form']?.type, 'password');
    });
  }
});
