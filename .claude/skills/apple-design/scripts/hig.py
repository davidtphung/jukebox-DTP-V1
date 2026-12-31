#!/usr/bin/env python3
"""Print a page of Apple's Human Interface Guidelines as plain text, live from developer.apple.com.

  python3 -I hig.py --list [word]     list page slugs, optionally only those matching a word
  python3 -I hig.py motion sliders    print one or more pages

It only sends GET requests to developer.apple.com and writes nothing to disk.
"""
import json
import re
import sys
import urllib.request

BASE = "https://developer.apple.com"
PAGE = BASE + "/tutorials/data/design/human-interface-guidelines/{}.json"
INDEX = BASE + "/tutorials/data/index/design--human-interface-guidelines"


def get(url):
    with urllib.request.urlopen(url, timeout=40) as r:
        return json.load(r)


def inline(nodes, refs):
    out = []
    for n in nodes or []:
        t = n.get("type")
        if t == "text":
            out.append(n.get("text", ""))
        elif t == "codeVoice":
            out.append(n.get("code", ""))
        elif t == "reference":
            out.append(refs.get(n.get("identifier"), {}).get("title", n.get("title", "")))
        elif t == "image":
            continue
        else:
            out.append(inline(n.get("inlineContent"), refs))
    return "".join(out)


def block(nodes, refs, pad=""):
    lines = []
    for n in nodes or []:
        t = n.get("type")
        if t == "heading":
            lines += ["", "#" * n.get("level", 2) + " " + n.get("text", "")]
        elif t == "paragraph":
            text = inline(n.get("inlineContent"), refs).strip()
            if text:
                lines.append(pad + text)
        elif t in ("unorderedList", "orderedList"):
            for item in n.get("items", []):
                body = block(item.get("content"), refs)
                lines.append(pad + "- " + " ".join(x.strip() for x in body if x.strip()))
        elif t == "aside":
            lines.append(pad + (n.get("name") or n.get("style") or "Note") + ": "
                         + " ".join(x.strip() for x in block(n.get("content"), refs)))
        elif t == "table":
            for row in n.get("rows", []):
                lines.append(pad + " | ".join(" ".join(block(c, refs)).strip() for c in row))
        elif t == "tabNavigator":
            for tab in n.get("tabs", []):
                lines += ["", "[" + tab.get("title", "") + "]"] + block(tab.get("content"), refs, pad)
        elif t == "row":
            for col in n.get("columns", []):
                lines += block(col.get("content"), refs, pad)
        elif "content" in n and isinstance(n["content"], list):
            lines += block(n["content"], refs, pad)
    return lines


def page(slug):
    if not re.fullmatch(r"[a-z0-9-]+", slug):
        raise SystemExit("not a page slug: " + slug)
    d = get(PAGE.format(slug))
    refs = d.get("references", {})
    out = ["# " + d["metadata"]["title"], BASE + "/design/human-interface-guidelines/" + slug,
           inline(d.get("abstract"), refs)]
    for s in d.get("primaryContentSections", []):
        out += block(s.get("content"), refs)
    return "\n".join(out)


def listing(word):
    def walk(nodes, depth=0):
        for n in nodes:
            slug = n.get("path", "").rsplit("/", 1)[-1]
            line = n.get("title", "") + "  " + slug
            if word in line.lower():
                print("  " * depth + line)
            walk(n.get("children", []), depth + 1)
    for tree in get(INDEX).get("interfaceLanguages", {}).values():
        walk(tree)


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args or args[0] in ("-h", "--help"):
        print(__doc__)
    elif args[0] == "--list":
        listing(args[1].lower() if len(args) > 1 else "")
    else:
        print("\n\n".join(page(a) for a in args))
