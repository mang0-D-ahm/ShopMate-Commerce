from __future__ import annotations

import nh3

ALLOWED_HTML_TAGS: set[str] = {
    "a",
    "b",
    "blockquote",
    "br",
    "code",
    "div",
    "em",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "hr",
    "i",
    "li",
    "ol",
    "p",
    "pre",
    "s",
    "span",
    "strong",
    "table",
    "tbody",
    "td",
    "th",
    "thead",
    "tr",
    "u",
    "ul",
}

ALLOWED_HTML_ATTRIBUTES: dict[str, set[str]] = {
    "a": {"href", "title"},
}

ALLOWED_URL_SCHEMES: set[str] = {"http", "https", "mailto"}


def sanitize_html(text: str) -> str:
    """Clean rich text HTML by stripping <script>, event handlers, and unsafe URLs."""
    if not text:
        return ""
    cleaned = nh3.clean(
        text,
        tags=ALLOWED_HTML_TAGS,
        attributes=ALLOWED_HTML_ATTRIBUTES,
        url_schemes=ALLOWED_URL_SCHEMES,
    )
    return cleaned.strip()


def sanitize_plain(text: str) -> str:
    """Strip all HTML/script content while keeping ordinary ampersands intact."""
    if not text:
        return ""
    cleaned = nh3.clean(text, tags=set())
    return cleaned.replace("&amp;", "&").strip()


def sanitize_safe_url(url: str) -> str:
    """Reject javascript:/data:/vbscript: URIs while preserving relative routes and http(s)."""
    trimmed = url.strip()
    lower = trimmed.lower()
    if lower.startswith(("javascript:", "data:", "vbscript:")):
        return "#"
    return trimmed
