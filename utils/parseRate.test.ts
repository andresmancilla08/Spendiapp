import { strict as assert } from 'assert';
import { parseRate } from './parseRate';

assert.equal(parseRate('25,52'), 25.52);
assert.equal(parseRate('25.52'), 25.52);
assert.equal(parseRate(' 30 '), 30);
assert.equal(parseRate(''), null);
assert.equal(parseRate('abc'), null);
assert.equal(parseRate('1,2,3'), null);
console.log('parseRate ok');
