/* eslint-disable no-console */
/**
 * Checks src/lib/transcript-viewer.js, behind the "View transcript" button.
 *
 * What matters: the page shows a ticket to exactly the people `/transcript`
 * would, the button is only offered where a member's device can open it, and
 * the page can never run script or be framed.
 */

const assert = require('assert');
const { join } = require('path');
const { PermissionsBitField } = require('discord.js');

const {
	canViewTranscript,
	isTicketId,
	viewerComponents,
	viewerHeaders,
	viewerOrigin,
	viewerPath,
	viewerUrl,
} = require(join(__dirname, '../src/lib/transcript-viewer'));

let pass = 0;
const ok = name => {
	console.log('  ok   ' + name);
	pass++;
};

const OPENER = '100000000000000001';
const STAFF = '100000000000000002';
const OTHER = '100000000000000003';
const SUPER = '100000000000000004';
const STAFF_ROLE = '200000000000000001';
const OTHER_ROLE = '200000000000000002';

const ticket = {
	category: { staffRoles: [STAFF_ROLE] },
	createdById: OPENER,
};

const member = ({
	manageGuild = false,
	roles = [],
} = {}) => ({
	permissions: { has: flag => manageGuild && flag === PermissionsBitField.Flags.ManageGuild },
	// A discord.js Collection, as far as canViewTranscript uses one.
	roles: { cache: { some: fn => roles.map(id => ({ id })).some(fn) } },
});

console.log('access');

assert.equal(canViewTranscript({
	member: null,
	ticket,
	userId: OPENER,
}), true);
ok('the opener can view it, even after leaving the guild');

assert.equal(canViewTranscript({
	member: member({ roles: [STAFF_ROLE] }),
	ticket,
	userId: STAFF,
}), true);
ok('a member with one of the category\'s staff roles can view it');

assert.equal(canViewTranscript({
	member: member({ manageGuild: true }),
	ticket,
	userId: STAFF,
}), true);
ok('a member with Manage Server can view it');

assert.equal(canViewTranscript({
	member: null,
	supers: [SUPER],
	ticket,
	userId: SUPER,
}), true);
ok('a superuser can view it');

assert.equal(canViewTranscript({
	member: member({ roles: [OTHER_ROLE] }),
	ticket,
	userId: OTHER,
}), false);
ok('another member without a staff role cannot');

assert.equal(canViewTranscript({
	member: null,
	ticket,
	userId: OTHER,
}), false);
ok('someone outside the guild cannot');

assert.equal(canViewTranscript({
	member: null,
	ticket,
	userId: undefined,
}), false);
ok('nobody without a user id');

assert.equal(canViewTranscript({
	member: member({ roles: [STAFF_ROLE] }),
	ticket: {
		category: null,
		createdById: OPENER,
	},
	userId: STAFF,
}), false);
ok('a staff role is not enough when the category is gone');

console.log('links');

assert.equal(viewerOrigin({ HTTP_EXTERNAL: 'https://tickets.example.org' }), 'https://tickets.example.org');
assert.equal(viewerOrigin({ HTTP_EXTERNAL: 'https://tickets.example.org/' }), 'https://tickets.example.org');
ok('offered over HTTPS, without a trailing slash');

assert.equal(viewerOrigin({ HTTP_EXTERNAL: 'http://localhost:8169' }), null);
assert.equal(viewerOrigin({ HTTP_EXTERNAL: 'http://203.0.113.5:8169' }), null);
assert.equal(viewerOrigin({}), null);
assert.equal(viewerOrigin({ HTTP_EXTERNAL: 'not a url' }), null);
ok('not offered over plain HTTP, or with no usable HTTP_EXTERNAL');

assert.equal(viewerOrigin({
	HTTP_EXTERNAL: 'https://tickets.example.org',
	TRANSCRIPT_VIEWER: 'false',
}), null);
ok('TRANSCRIPT_VIEWER=false turns it off');

assert.equal(viewerPath('1234567890123456789'), '/transcripts/1234567890123456789');
assert.equal(
	viewerUrl('1234567890123456789', { HTTP_EXTERNAL: 'https://tickets.example.org' }),
	'https://tickets.example.org/transcripts/1234567890123456789',
);
assert.equal(viewerUrl('1234567890123456789', { HTTP_EXTERNAL: 'http://localhost:8169' }), null);
ok('the button links to the ticket\'s page');

const [row] = viewerComponents('1234567890123456789', 'View transcript', { HTTP_EXTERNAL: 'https://tickets.example.org' });
const button = row.toJSON().components[0];
assert.equal(button.url, 'https://tickets.example.org/transcripts/1234567890123456789');
assert.equal(button.label, 'View transcript');
assert.deepEqual(viewerComponents('1234567890123456789', 'View transcript', { HTTP_EXTERNAL: 'http://localhost:8169' }), []);
ok('the archive message gets a link button only when the viewer is on');

assert.equal(isTicketId('1234567890123456789'), true);
assert.equal(isTicketId('12345'), false);
assert.equal(isTicketId('../etc/passwd'), false);
assert.equal(isTicketId('1234567890123456789 '), false);
assert.equal(isTicketId(undefined), false);
ok('only snowflakes are accepted as ticket ids');

console.log('headers');

const headers = viewerHeaders(true);
const csp = headers['Content-Security-Policy'];
assert.match(csp, /default-src 'none'/);
assert.doesNotMatch(csp, /script-src/);
assert.match(csp, /frame-ancestors 'none'/);
ok('the page can run no script and cannot be framed');

assert.equal(headers['Cache-Control'], 'private, no-store');
assert.equal(headers['X-Content-Type-Options'], 'nosniff');
assert.equal(headers['Content-Type'], 'text/html; charset=utf-8');
assert.equal(viewerHeaders(false)['Content-Type'], 'text/plain; charset=utf-8');
ok('never cached, never sniffed, and a text template is served as text');

console.log(`\n[check-transcript-viewer] ${pass} checks passed`);
