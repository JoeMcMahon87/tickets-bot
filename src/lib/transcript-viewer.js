/**
 * The transcript viewer: a closed ticket's transcript as a web page on the
 * dashboard, linked from the archive message by a "View transcript" button.
 *
 * Why it exists: an HTML transcript attached to a Discord message cannot be
 * previewed in Discord. Members have to download it and open it locally,
 * which is enough friction that most never do. A link opens in one tap, in
 * Discord's own browser on mobile.
 *
 * Why a route rather than a link to the file in S3: a presigned S3 link dies
 * within 7 days at most, and making it last means a public, unrevocable URL
 * to ticket content. The viewer instead renders from the archive on every
 * visit, behind Discord login, so the link never expires and the images in it
 * are signed fresh each time.
 *
 * This module is pure: no Discord, Prisma or S3. The route that uses it is
 * src/routes/transcripts/[ticket].js, and scripts/check-transcript-viewer.js
 * exercises it directly.
 */

const {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	PermissionsBitField,
} = require('discord.js');

/**
 * Where the dashboard is reached from outside, or null if it cannot be.
 *
 * A link button needs a URL a member's device can open. `http://localhost`
 * (the SSH tunnel deployment) only works on the machine doing the tunnelling,
 * and plain HTTP would carry the session cookie in the clear, so the viewer
 * is only offered over HTTPS. `TRANSCRIPT_VIEWER=false` turns it off.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string?} the origin, without a trailing slash
 */
function viewerOrigin(env = process.env) {
	if (env.TRANSCRIPT_VIEWER === 'false') return null;
	const external = env.HTTP_EXTERNAL ?? '';
	let url;
	try {
		url = new URL(external);
	} catch {
		return null;
	}
	if (url.protocol !== 'https:') return null;
	return url.origin;
}

/**
 * The path of a ticket's transcript page.
 * @param {string} ticketId
 * @returns {string}
 */
const viewerPath = ticketId => `/transcripts/${encodeURIComponent(ticketId)}`;

/**
 * The full URL of a ticket's transcript page, or null if the viewer is off.
 * @param {string} ticketId
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string?}
 */
function viewerUrl(ticketId, env = process.env) {
	const origin = viewerOrigin(env);
	return origin ? origin + viewerPath(ticketId) : null;
}

/**
 * The message components for a "View transcript" link button: an empty list
 * when the viewer is off, so the result can always be passed to `send`.
 * @param {string} ticketId
 * @param {string} label
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {ActionRowBuilder[]}
 */
function viewerComponents(ticketId, label, env = process.env) {
	const url = viewerUrl(ticketId, env);
	if (!url) return [];
	return [
		new ActionRowBuilder().addComponents(
			new ButtonBuilder()
				.setStyle(ButtonStyle.Link)
				.setURL(url)
				.setEmoji('📄')
				.setLabel(label),
		),
	];
}

/**
 * Whether a string looks like a ticket id (a Discord snowflake), so the route
 * can refuse anything else before touching the database.
 * @param {string} id
 * @returns {boolean}
 */
const isTicketId = id => typeof id === 'string' && /^\d{17,19}$/.test(id);

/**
 * Whether a user may read a ticket's transcript.
 *
 * The same rules as `/transcript` (src/commands/slash/transcript.js), so the
 * page shows nobody anything the command would not:
 *
 *  - the member who opened the ticket, even if they have since left;
 *  - a bot superuser;
 *  - a member of the ticket's guild with Manage Server, or one of the
 *    category's staff roles.
 *
 * @param {object} options
 * @param {{createdById: string, category: {staffRoles: string[]}}} options.ticket
 * @param {string} options.userId the logged-in user
 * @param {import("discord.js").GuildMember?} options.member that user in the
 *   ticket's guild, or null if they are not in it
 * @param {string[]} [options.supers]
 * @returns {boolean}
 */
function canViewTranscript({
	member,
	supers = [],
	ticket,
	userId,
}) {
	if (!userId) return false;
	if (ticket.createdById === userId) return true;
	if (supers.includes(userId)) return true;
	if (!member) return false;
	if (member.permissions?.has(PermissionsBitField.Flags.ManageGuild)) return true;
	const staffRoles = ticket.category?.staffRoles ?? [];
	return member.roles?.cache?.some(role => staffRoles.includes(role.id)) ?? false;
}

const CSP = [
	'default-src \'none\'',
	'img-src https: data:',
	'media-src https:',
	'style-src \'unsafe-inline\'',
	'base-uri \'none\'',
	'form-action \'none\'',
	'frame-ancestors \'none\'',
].join('; ');

/**
 * Response headers for a rendered transcript page.
 *
 * The template already carries a script-free CSP in a meta tag; sending it as
 * a header as well means it also holds for a custom template without one, and
 * `frame-ancestors` only works as a header. The page is never cached, because
 * it is someone's ticket and the image URLs in it are short-lived.
 *
 * @param {boolean} html
 * @returns {Record<string, string>}
 */
function viewerHeaders(html) {
	return {
		'Cache-Control': 'private, no-store',
		'Content-Security-Policy': CSP,
		'Content-Type': html ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8',
		'Referrer-Policy': 'no-referrer',
		'X-Content-Type-Options': 'nosniff',
		'X-Robots-Tag': 'noindex, nofollow',
	};
}

module.exports = {
	canViewTranscript,
	isTicketId,
	viewerComponents,
	viewerHeaders,
	viewerOrigin,
	viewerPath,
	viewerUrl,
};
