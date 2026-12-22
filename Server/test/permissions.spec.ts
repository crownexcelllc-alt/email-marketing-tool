import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ALL_PERMISSIONS_WILDCARD,
  hasFeaturePermission,
  normalizePermissions,
  Permission,
} from '../src/common/constants/permission.enum';

test('an absent permission list preserves legacy unrestricted access', () => {
  assert.equal(hasFeaturePermission(undefined, Permission.CONTACTS, 'view'), true);
  assert.equal(hasFeaturePermission(undefined, Permission.CONTACTS, 'edit'), true);
  assert.deepEqual(normalizePermissions(undefined), {
    permissions: [ALL_PERMISSIONS_WILDCARD],
    invalid: [],
  });
});

test('an explicit empty permission list denies every feature', () => {
  assert.equal(hasFeaturePermission([], Permission.CONTACTS, 'view'), false);
  assert.equal(hasFeaturePermission([], Permission.CONTACTS, 'edit'), false);
  assert.deepEqual(normalizePermissions([]), { permissions: [], invalid: [] });
});

test('legacy bare feature grants retain view and edit access', () => {
  const grants = [Permission.CONTACTS];
  assert.equal(hasFeaturePermission(grants, Permission.CONTACTS, 'view'), true);
  assert.equal(hasFeaturePermission(grants, Permission.CONTACTS, 'edit'), true);
});

test('view-only grants allow reads and deny edits', () => {
  const grants = [`${Permission.CONTACTS}:view`];
  assert.equal(hasFeaturePermission(grants, Permission.CONTACTS, 'view'), true);
  assert.equal(hasFeaturePermission(grants, Permission.CONTACTS, 'edit'), false);
  assert.equal(hasFeaturePermission(grants, Permission.CAMPAIGNS, 'view'), false);
});

test('edit grants allow both reads and edits', () => {
  const grants = [`${Permission.TEAM}:edit`];
  assert.equal(hasFeaturePermission(grants, Permission.TEAM, 'view'), true);
  assert.equal(hasFeaturePermission(grants, Permission.TEAM, 'edit'), true);
});

test('normalization accepts scoped grants and preserves explicit denial', () => {
  assert.deepEqual(normalizePermissions([`${Permission.CONTACTS}:view`]), {
    permissions: [`${Permission.CONTACTS}:view`],
    invalid: [],
  });
  assert.deepEqual(normalizePermissions(['contacts:delete']), {
    permissions: ['contacts:delete'],
    invalid: ['contacts:delete'],
  });
});
