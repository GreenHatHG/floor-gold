// linux.do answers a server-side search kill-switch with HTTP 200 and an error string in the
// body: "网站负载过大，搜索被禁用，请稍后再试". A 200 is not proof the window is empty.
export function searchDisabled(doc: unknown): string | null {
	const e = (doc as { grouped_search_result?: { error?: unknown } } | null | undefined)?.grouped_search_result?.error;
	return typeof e === "string" && e ? e : null;
}
