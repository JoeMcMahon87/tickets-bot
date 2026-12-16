/**
 * GET /transcripts/:ticket -- a ticket's transcript as a web page.
 *
 * Linked from the "View transcript" button on the archive message. See
 * src/lib/transcript-viewer.js for why this exists and who may read it.
 *
 * Not behind `fastify.authenticate`, because that answers a missing session
 * with a JSON 401, and the person arriving here has just tapped a button in
 * Discord. They are sent through Discord login instead and brought back.
 * That also happens on the first tap from Discord even when they are logged
 * in: the session cookie is `SameSite=Strict`, so a navigation from another
 * site arrives without it, and the round trip through login is what restores
 * it. With the app already authorised, Discord skips the consent screen.
 */

const {
	fetchTicketForTranscript,
	renderTranscript,
} = require('../../lib/tickets/transcript');
const {
	canViewTranscript,
	isTicketId,
	viewerHeaders,
	viewerPath,
} = require('../../lib/transcript-viewer');

const page = (title, text) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#ddd;background:#1e1f22}</style>
</head><body><h1>${title}</h1><p>${text}</p></body></html>`;

module.exports.get = () => ({
	handler: async function (req, res) {
		/** @type {import("client")} */
		const { client } = req.routeOptions.config;
		const ticketId = req.params.ticket;

		const send = (code, title, text) => res
			.code(code)
			.headers(viewerHeaders(true))
			.send(page(title, text));

		if (process.env.TRANSCRIPT_VIEWER === 'false') return send(404, 'Not found', 'The transcript viewer is turned off.');
		if (!isTicketId(ticketId)) return send(404, 'Not found', 'There is no such transcript.');

		let user;
		try {
			user = await req.jwtVerify();
			if (user.expiresAt < Date.now()) throw 'expired';
			if (user.createdAt < new Date(process.env.INVALIDATE_TOKENS).getTime()) throw 'expired';
		} catch {
			const login = '/auth/login?' + new URLSearchParams({ r: viewerPath(ticketId) });
			return res.redirect(login, 302);
		}

		const ticket = await fetchTicketForTranscript(client, { id: ticketId });

		// The same answer for "no such ticket" and "not yours", so the page
		// cannot be used to find out which ticket ids exist.
		const denied = () => send(404, 'Not found', 'There is no such transcript, or you do not have access to it.');
		if (!ticket) return denied();

		const guild = client.guilds.cache.get(ticket.guildId);
		let member = null;
		if (guild && ticket.createdById !== user.id) {
			try {
				member = await guild.members.fetch(user.id);
			} catch {
				member = null; // not in the guild
			}
		}

		if (!canViewTranscript({
			member,
			supers: client.supers,
			ticket,
			userId: user.id,
		})) return denied();

		const {
			html,
			transcript,
		} = await renderTranscript(client, ticket, { embedImages: false });

		return res
			.code(200)
			.headers(viewerHeaders(html))
			.send(transcript);
	},
});
