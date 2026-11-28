#!/usr/bin/env python3
"""Select the next ready native sub-issue without changing GitHub state."""

import argparse
import json
import re
import subprocess
import sys


REPOSITORY = "RitwikGhosal/workflow-lab"
PARENT = 1


class SchedulerError(Exception):
    """GitHub could not provide a trustworthy scheduling result."""


def github_list(endpoint):
    try:
        result = subprocess.run(
            ["gh", "api", "--method", "GET", "--paginate", endpoint + "?per_page=100"],
            check=True, capture_output=True, text=True, timeout=30,
        )
    except subprocess.CalledProcessError as error:
        raise SchedulerError(f"GET {endpoint}: {error.stderr.strip() or str(error)}") from error
    except (OSError, subprocess.TimeoutExpired) as error:
        raise SchedulerError(f"GET {endpoint}: {error}") from error
    # gh emits one JSON array per page, including on CLI versions without --slurp.
    remaining = result.stdout.strip()
    if not remaining:
        raise SchedulerError(f"GET {endpoint}: empty response")
    items = []
    decoder = json.JSONDecoder()
    while remaining:
        try:
            page, end = decoder.raw_decode(remaining)
        except ValueError as error:
            raise SchedulerError(f"GET {endpoint}: invalid JSON") from error
        if not isinstance(page, list) or not all(isinstance(item, dict) for item in page):
            raise SchedulerError(f"GET {endpoint}: expected an array of issues")
        if any(item.get("state") not in ("open", "closed") for item in page):
            raise SchedulerError(f"GET {endpoint}: missing or invalid issue state")
        items.extend(page)
        remaining = remaining[end:].lstrip()
    return items


def select_issue():
    """Return the first eligible issue in native order, or None."""
    children = github_list(f"repos/{REPOSITORY}/issues/{PARENT}/sub_issues")
    for child in children:
        if not isinstance(child.get("assignees"), list) or not isinstance(child.get("labels"), list):
            raise SchedulerError("Invalid GitHub sub-issue: expected assignees and labels arrays")
        if any(not isinstance(label, dict) or not isinstance(label.get("name"), str)
               for label in child["labels"]):
            raise SchedulerError("Invalid GitHub sub-issue: expected label names")
        if child["state"] != "open" or child["assignees"]:
            continue
        if not any(label["name"] == "ready-for-agent" for label in child["labels"]):
            continue
        if (type(child.get("number")) is not int or child["number"] < 1
                or not isinstance(child.get("title"), str)
                or not isinstance(child.get("html_url"), str)
                or not isinstance(child.get("url"), str)
                or not re.fullmatch(r"https://api\.github\.com/repos/[^/]+/[^/]+/issues/[1-9][0-9]*", child["url"])):
            raise SchedulerError("Invalid GitHub sub-issue: missing or invalid issue metadata")
        # Sub-issues may belong to another repository; use their own API paths.
        endpoint = child["url"].removeprefix("https://api.github.com/")
        blockers = github_list(endpoint + "/dependencies/blocked_by")
        if all(blocker["state"] == "closed" for blocker in blockers):
            return {"number": child["number"], "title": child["title"], "url": child["html_url"]}
    return None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="Print JSON instead of text")
    args = parser.parse_args(argv)
    try:
        selected = select_issue()
    except SchedulerError as error:
        print(f"Scheduler error: {error}", file=sys.stderr)
        return 1
    if selected is None:
        print("null" if args.json else "No eligible tickets found.")
        return 0
    print(json.dumps(selected) if args.json else f"#{selected['number']}: {selected['title']}\n{selected['url']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
