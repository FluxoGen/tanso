/**
 * MangaPill genre/status resolution utilities.
 *
 * MangaPill's search page accepts `genre` and `status` query params.
 * The aggregator passes MangaDex tag UUIDs in `options.genres`, so we
 * resolve those UUIDs to English names via the MangaDex tag cache, then
 * match against MangaPill's supported set (fetched dynamically from their search page).
 */

import { getMangaTags } from '@/providers/mangadex';
import * as cheerio from 'cheerio';
import { fetchWithRetry } from '@/lib/fetch-utils';

let cachedGenres: Set<string> | null = null;
const MANGAPILL_GENRES_LOWER = new Map<string, string>();

/**
 * Fetch the genre list from MangaPill's search page.
 * Caches the result indefinitely (genres rarely change).
 */
async function fetchMangaPillGenres(): Promise<Set<string>> {
	if (cachedGenres) return cachedGenres;

	try {
		const res = await fetchWithRetry('https://mangapill.com/search');
		const html = await res.text();
		const $ = cheerio.load(html);

		const genres = new Set<string>();
		$('input[name="genre"]').each((_, el) => {
			const value = $(el).attr('value');
			if (value) genres.add(value);
		});

		cachedGenres = genres;

		// Build lowercase map for case-insensitive matching
		MANGAPILL_GENRES_LOWER.clear();
		for (const g of genres) {
			MANGAPILL_GENRES_LOWER.set(g.toLowerCase(), g);
		}

		return genres;
	} catch {
		// Fallback to empty set on network failure — silently skip genre filtering
		cachedGenres = new Set();
		return cachedGenres;
	}
}

const STATUS_MAP: Record<string, string> = {
	ongoing: 'publishing',
	completed: 'finished',
	hiatus: 'on hiatus',
	cancelled: 'discontinued',
};

/**
 * Resolve MangaDex tag UUIDs to MangaPill genre names.
 * Returns only genres MangaPill actually supports.
 */
export async function resolveGenres(tagIds: string[]): Promise<string[]> {
	if (tagIds.length === 0) return [];

	try {
		await fetchMangaPillGenres(); // Ensure genres are cached
		const allTags = await getMangaTags();
		const idToName = new Map(allTags.map((t) => [t.id, t.name]));

		const resolved: string[] = [];
		for (const id of tagIds) {
			const name = idToName.get(id);
			if (!name) continue;
			const mpGenre = MANGAPILL_GENRES_LOWER.get(name.toLowerCase());
			if (mpGenre) resolved.push(mpGenre);
		}
		return resolved;
	} catch {
		return [];
	}
}

/**
 * Map an internal status value (MangaDex-style) to MangaPill's status param.
 */
export function resolveStatus(status: string | undefined): string | undefined {
	if (!status) return undefined;
	return STATUS_MAP[status.toLowerCase()];
}

/**
 * Build the genre & status portion of the MangaPill search URL.
 */
export function buildFilterParams(genres: string[], status?: string): string {
	const parts: string[] = [];
	for (const g of genres) {
		parts.push(`genre=${encodeURIComponent(g)}`);
	}
	if (status) {
		parts.push(`status=${encodeURIComponent(status)}`);
	}
	return parts.join('&');
}
