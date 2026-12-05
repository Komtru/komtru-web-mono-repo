// What a courier may be shown, as pure rules (owner decision, 2026-12-05).
//
// This is the first of the three levels the privacy boundary is pinned at. The rule itself lives
// here, with no database and no HTTP, so that "a phone number before the pickup step" is a
// statement about a function rather than about a lucky query. The other two levels are the service
// (packages-disclosure.int.test.ts, through the real tables) and the route (the same file, through
// the real mount, with the response schema enforcing it a third time).
import { describe, expect, it } from 'vitest';
import {
  addressCityId,
  addressStateId,
  contactFor,
  contactNotAvailable,
  contactStepAllowed,
  disclosureFor,
  firstNameOf,
  itemFor,
  placeFor,
} from '../../../src/modules/logistics/domain/disclosure.js';

const PICKUP_ADDRESS = {
  street: '14 Adeola Odeku Street',
  landmark: 'Opposite Eko Hotel',
  recipient: 'Chidi Okeke',
  phone: '+2348031234567',
  state_id: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a01',
  city_id: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a02',
  label: 'Shop',
  source_address_id: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a03',
};

const NAMES = { city: 'Ikeja', state: 'Lagos' };

describe('what a package discloses (owner decision, 2026-12-05)', () => {
  describe('the level a stage is at', () => {
    it('is BOARD only while the package is REQUESTED, and WORKING from the accept onwards', () => {
      expect(disclosureFor('REQUESTED')).toBe('BOARD');
      for (const status of ['ACCEPTED', 'PICKED_UP', 'PACKAGED', 'SHIPPED', 'DELIVERED'] as const) {
        expect(disclosureFor(status), status).toBe('WORKING');
      }
    });

    it('treats a rejected package as BOARD again: the company turned the job down', () => {
      expect(disclosureFor('REJECTED')).toBe('BOARD');
    });
  });

  describe('a place', () => {
    it('shows the city and the state and nothing else before the accept', () => {
      expect(placeFor(PICKUP_ADDRESS, 'BOARD', NAMES)).toEqual({
        city: 'Ikeja',
        state: 'Lagos',
        streetLine: null,
        landmark: null,
        firstName: null,
      });
    });

    it('shows the street, the landmark and a first name once the job is accepted', () => {
      expect(placeFor(PICKUP_ADDRESS, 'WORKING', NAMES)).toEqual({
        city: 'Ikeja',
        state: 'Lagos',
        streetLine: '14 Adeola Odeku Street',
        landmark: 'Opposite Eko Hotel',
        firstName: 'Chidi',
      });
    });

    it('never carries a phone number at either level, under any key', () => {
      for (const level of ['BOARD', 'WORKING'] as const) {
        const place = placeFor(PICKUP_ADDRESS, level, NAMES);
        expect(Object.keys(place).sort()).toEqual(['city', 'firstName', 'landmark', 'state', 'streetLine']);
        expect(JSON.stringify(place)).not.toContain('8031234567');
      }
    });

    it('never carries the surname: a first name is the whole of what was decided', () => {
      expect(JSON.stringify(placeFor(PICKUP_ADDRESS, 'WORKING', NAMES))).not.toContain('Okeke');
    });

    it('is all nulls for a trade with no address on that side rather than a throw', () => {
      expect(placeFor(null, 'WORKING', { city: null, state: null })).toEqual({
        city: null,
        state: null,
        streetLine: null,
        landmark: null,
        firstName: null,
      });
    });

    it('reports an empty landmark as none, because an empty one is what the parties stored', () => {
      expect(placeFor({ ...PICKUP_ADDRESS, landmark: '' }, 'WORKING', NAMES).landmark).toBeNull();
    });
  });

  describe('a first name', () => {
    it('is the first word of what that party typed on their own address', () => {
      expect(firstNameOf('Chidi Okeke')).toBe('Chidi');
      expect(firstNameOf('  Ada   Nwosu ')).toBe('Ada');
      expect(firstNameOf('Tunde')).toBe('Tunde');
    });

    it('is null for nothing, a blank, and anything that is not a string', () => {
      expect(firstNameOf('')).toBeNull();
      expect(firstNameOf('   ')).toBeNull();
      expect(firstNameOf(undefined)).toBeNull();
      expect(firstNameOf(42)).toBeNull();
    });
  });

  describe('the item', () => {
    const spec = {
      brand: 'Apple',
      model: 'iPhone 15',
      size: 'Medium',
      serial_imei: '356938035643809',
      condition: 'Used — good',
    };

    it('shows the size and no description before the accept', () => {
      expect(itemFor(spec, 'BOARD')).toEqual({ size: 'Medium', description: null });
    });

    it('shows a short description once the job is accepted', () => {
      expect(itemFor(spec, 'WORKING')).toEqual({ size: 'Medium', description: 'Apple iPhone 15' });
    });

    it('never discloses the serial number or IMEI, at either level', () => {
      for (const level of ['BOARD', 'WORKING'] as const) {
        expect(JSON.stringify(itemFor(spec, level)), level).not.toContain('356938035643809');
      }
    });

    it('never discloses a key outside the allowlist, however the category names it', () => {
      const nosy = { owner_name: 'Ada Nwosu', buyer_phone: '+2348031234567', receipt_no: 'RC-9', size: 'S' };
      expect(itemFor(nosy, 'WORKING')).toEqual({ size: 'S', description: null });
    });

    it('falls back to a title or a name when a category has no brand or model', () => {
      expect(itemFor({ title: 'Ankara gown' }, 'WORKING').description).toBe('Ankara gown');
      expect(itemFor({ name: 'Standing fan' }, 'WORKING').description).toBe('Standing fan');
    });

    it('bounds the description, so a spec field cannot be used as a message channel', () => {
      const long = itemFor({ title: 'x'.repeat(500) }, 'WORKING').description;
      expect(long).toHaveLength(80);
    });

    it('is all nulls for a spec that is not an object', () => {
      expect(itemFor(null, 'WORKING')).toEqual({ size: null, description: null });
      expect(itemFor(['a'], 'WORKING')).toEqual({ size: null, description: null });
    });

    it('has no size where the category defines none, rather than inventing one', () => {
      expect(itemFor({ brand: 'Apple', model: 'iPhone 15' }, 'BOARD').size).toBeNull();
    });
  });

  describe('a phone number', () => {
    it('may be asked for at exactly one stage per step', () => {
      const allowed: [string, string][] = [
        ['ACCEPTED', 'PICKUP'],
        ['SHIPPED', 'DELIVERY'],
      ];
      for (const status of [
        'REQUESTED',
        'ACCEPTED',
        'REJECTED',
        'PICKED_UP',
        'PACKAGED',
        'SHIPPED',
        'DELIVERED',
      ] as const) {
        for (const step of ['PICKUP', 'DELIVERY'] as const) {
          const expected = allowed.some(([s, p]) => s === status && p === step);
          expect(contactStepAllowed(status, step), `${status}/${step}`).toBe(expected);
        }
      }
    });

    it('is refused before the pickup step with a 409 that names the stage', () => {
      const error = contactNotAvailable('REQUESTED', 'PICKUP');
      expect(error.status).toBe(409);
      expect(error.code).toBe('CONTACT_NOT_AVAILABLE');
    });

    it('is refused again once the step is over, so a finished job keeps no way back to it', () => {
      expect(contactNotAvailable('DELIVERED', 'DELIVERY').status).toBe(409);
      expect(contactStepAllowed('DELIVERED', 'DELIVERY')).toBe(false);
    });

    it('comes with the same first name the place shows, and never the surname', () => {
      expect(contactFor(PICKUP_ADDRESS, 'PICKUP')).toEqual({
        step: 'PICKUP',
        firstName: 'Chidi',
        phone: '+2348031234567',
      });
    });

    it('is null, not absent, when that side stored no number', () => {
      const { phone: _dropped, ...withoutPhone } = PICKUP_ADDRESS;
      expect(contactFor(withoutPhone, 'DELIVERY')).toEqual({
        step: 'DELIVERY',
        firstName: 'Chidi',
        phone: null,
      });
    });
  });

  describe('the ids a snapshot is resolved by', () => {
    it('reads the city and the state out of a snapshot, and null out of anything else', () => {
      expect(addressCityId(PICKUP_ADDRESS)).toBe(PICKUP_ADDRESS.city_id);
      expect(addressStateId(PICKUP_ADDRESS)).toBe(PICKUP_ADDRESS.state_id);
      expect(addressCityId(null)).toBeNull();
      expect(addressCityId({ city_id: 42 })).toBeNull();
    });
  });
});
