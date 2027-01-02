import { expect, test } from 'vitest';
import { pack, unpack, unpackStored } from './stored-form';

test('what was stored comes back', () => {
  expect(unpack(pack([1, { a: 'b' }]))).toEqual([1, { a: 'b' }]);
  expect(unpackStored(null)).toBeUndefined();
});

test('the form of version 1 stays readable', () => {
  expect(unpack('{"version":1,"value":{"theme":"dark"}}')).toEqual({ theme: 'dark' });
});

test('another version is refused instead of being misread', () => {
  expect(() => unpack('{"version":2,"value":[]}')).toThrow('another version');
  expect(() => unpack('{"views":[]}')).toThrow('another version');
});
