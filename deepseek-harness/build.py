#!/usr/bin/env python3
"""Make every plugin directory a DeepSeek Harness (DSH) bundle, the npm package dsh-<plugin>.

For each plugin in .claude-plugin/marketplace.json this writes, inside plugins/<plugin>/:

    package.json         npm manifest with the DSH bundle declaration; version from .claude-plugin/plugin.json
    locale/en.json       title and one-line description on the DSH Plugins page
    dsh/cordis.patch.yml the plugin rows the bundle adds to a DSH profile
    dsh/skills.js        skill provider (copy of deepseek-harness/skills.js)
    dsh/skills.json      skill catalog from each SKILL.md's frontmatter
    dsh/icon.svg         Researchzy icon
    dsh/connector.js     the Researchzy MCP connection (copy of deepseek-harness/connector.js), researchzy only

The skills themselves are not copied: the package is the plugin directory, and `files` in package.json keeps the
Claude Code and Codex manifests out of it. Run this after changing a skill's frontmatter, adding or removing a skill,
or setting a new version; `--check` (used by the tests) fails when a generated file is out of date.

    python3 deepseek-harness/build.py [--check]
"""

import argparse
import json
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "deepseek-harness"
CORE = "researchzy"
REPOSITORY = "https://github.com/Researchzy/Researchzy-academic-skills"
# DSH releases each bundle runs on (DSH matches prereleases too). MCP OAuth (mcp-client oauth.clientId) and the
# Plugins page account (dsh-mcp-account) arrived in 0.2.3-alpha.1; the skill provider API is unchanged since 0.2.0.
CONNECTOR_RANGE = ">=0.2.3-alpha.1"
SKILLS_RANGE = ">=0.2.0-rc.2"
SHIPPED = ("LICENSE", "THIRD_PARTY_NOTICES.md", "licenses", "requirements.txt")
GENERATED_DIRS = ("dsh", "locale")


def frontmatter(path: Path) -> dict:
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---"):
        raise SystemExit(f"{path}: no frontmatter")
    data = yaml.safe_load(text.split("---", 2)[1])
    if not data.get("name") or not data.get("description"):
        raise SystemExit(f"{path}: frontmatter needs name and description")
    if data["name"] != path.parent.name:
        raise SystemExit(f"{path}: name {data['name']!r} differs from its directory")
    return data


def json_text(value) -> str:
    return json.dumps(value, indent=2, ensure_ascii=False) + "\n"


def package_json(plugin: str, manifest: dict, directory: Path) -> dict:
    core = plugin == CORE
    entry = "./dsh/connector.js" if core else "./dsh/skills.js"
    # Under DSH the plugin that connects Researchzy is the package dsh-researchzy.
    description = manifest["description"].replace("the researchzy plugin", "the dsh-researchzy plugin")
    return {
        "name": f"dsh-{plugin}",
        "version": manifest["version"],
        "description": description,
        "icon": "./dsh/icon.svg",
        "type": "module",
        "main": entry,
        "exports": {
            ".": entry,
            "./skills": "./dsh/skills.js",
            "./locale/*.json": "./locale/*.json",
            "./dsh/cordis.patch.yml": "./dsh/cordis.patch.yml",
            "./package.json": "./package.json",
        },
        # Python caches from running the skills' scripts or tests locally stay out of a package published by hand.
        "files": ["dsh", "skills", "locale", *(name for name in SHIPPED if (directory / name).exists()), "!**/__pycache__"],
        "license": "Apache-2.0",
        "author": "Researchzy",
        "homepage": f"{REPOSITORY}/tree/main/plugins/{plugin}#readme",
        "bugs": f"{REPOSITORY}/issues",
        "repository": {"type": "git", "url": f"git+{REPOSITORY}.git", "directory": f"plugins/{plugin}"},
        "keywords": ["dsh-plugin", "deepseek-harness", *manifest.get("keywords", [])],
        "engines": {"dsh": CONNECTOR_RANGE if core else SKILLS_RANGE},
        "dsh": {"bundle": {"patch": "./dsh/cordis.patch.yml"}},
    }


def locale(plugin: str, manifest: dict) -> dict:
    """The Plugins page title and one-line description (DSH reads locale/<language>.json, then falls back to en)."""
    title = " ".join(word.capitalize() for word in plugin.split("-"))
    first_sentence = manifest["description"].split(": ")[0].split(". ")[0].rstrip(".") + "."
    return {"meta": {"title": title, "description": first_sentence}}


def patch(plugin: str) -> str:
    rows = []
    if plugin == CORE:
        rows.append(f"    - id: {plugin}\n      name: dsh-{plugin}\n")
    rows.append(f"    - id: {plugin}-skills\n      name: dsh-{plugin}/skills\n")
    return "- insert:\n" + "".join(rows)


def outputs() -> dict[Path, bytes]:
    """Every generated file, by path."""
    marketplace = json.loads((ROOT / ".claude-plugin" / "marketplace.json").read_text(encoding="utf-8"))
    files = {}
    for entry in marketplace["plugins"]:
        plugin = entry["name"]
        directory = ROOT / "plugins" / plugin
        manifest = json.loads((directory / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))
        skills = []
        for skill_md in sorted((directory / "skills").glob("*/SKILL.md")):
            data = frontmatter(skill_md)
            skills.append({"name": data["name"], "description": " ".join(str(data["description"]).split())})
        text = {
            "package.json": json_text(package_json(plugin, manifest, directory)),
            "locale/en.json": json_text(locale(plugin, manifest)),
            "dsh/cordis.patch.yml": patch(plugin),
            "dsh/skills.json": json_text(skills),
        }
        for relative, content in text.items():
            files[directory / relative] = content.encode("utf-8")
        files[directory / "dsh" / "skills.js"] = (SOURCE / "skills.js").read_bytes()
        files[directory / "dsh" / "icon.svg"] = (SOURCE / "icon.svg").read_bytes()
        if plugin == CORE:
            files[directory / "dsh" / "connector.js"] = (SOURCE / "connector.js").read_bytes()
    return files


def stale(files: dict[Path, bytes]) -> list[Path]:
    """Files in the generated directories that the build no longer writes."""
    found = []
    for directory in (ROOT / "plugins").iterdir():
        for name in GENERATED_DIRS:
            if (directory / name).is_dir():
                found += [path for path in (directory / name).rglob("*") if path.is_file() and path not in files]
    return sorted(found)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="fail if a generated file is missing or out of date")
    args = parser.parse_args()
    files = outputs()
    changed = [path for path, content in files.items() if not path.exists() or path.read_bytes() != content]
    extra = stale(files)
    if args.check:
        for path in changed:
            print(f"out of date: {path.relative_to(ROOT)}")
        for path in extra:
            print(f"not generated: {path.relative_to(ROOT)}")
        if changed or extra:
            print("Run python3 deepseek-harness/build.py")
            sys.exit(1)
        return
    for path in changed:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(files[path])
        print(f"wrote {path.relative_to(ROOT)}")
    for path in extra:
        path.unlink()
        print(f"removed {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
