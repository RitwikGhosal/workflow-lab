"""Scheduler CLI tests; only the external GitHub CLI is mocked."""

import contextlib
import io
import json
import subprocess
import unittest
from unittest.mock import patch

from scripts import next_issue


REPO = "RitwikGhosal/workflow-lab"
CHILDREN = f"repos/{REPO}/issues/1/sub_issues?per_page=100"


def issue(number, **changes):
    result = {
        "number": number, "title": f"Task {number}", "state": "open",
        "assignees": [], "labels": [{"name": "ready-for-agent"}],
        "url": f"https://api.github.com/repos/{REPO}/issues/{number}",
        "html_url": f"https://github.com/{REPO}/issues/{number}",
    }
    result.update(changes)
    return result


def blockers(number):
    return f"repos/{REPO}/issues/{number}/dependencies/blocked_by?per_page=100"


class SchedulerTests(unittest.TestCase):
    def run_cli(self, responses, *args):
        def github(command, **kwargs):
            # Every request, including paginated ones, must be read-only.
            self.assertEqual(command[:4], ["gh", "api", "--method", "GET"])
            self.assertIn("--paginate", command)
            endpoint = command[-1]
            response = responses[endpoint]
            if isinstance(response, Exception):
                raise response
            output = response if isinstance(response, str) else json.dumps(response)
            return subprocess.CompletedProcess(command, 0, stdout=output, stderr="")

        stdout, stderr = io.StringIO(), io.StringIO()
        with patch("subprocess.run", side_effect=github):
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                code = next_issue.main(list(args))
        return code, stdout.getvalue(), stderr.getvalue()

    def test_selects_first_eligible_in_native_order(self):
        code, output, error = self.run_cli({
            CHILDREN: [issue(9), issue(3)], blockers(9): [],
        }, "--json")
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(output), {
            "number": 9, "title": "Task 9",
            "url": f"https://github.com/{REPO}/issues/9",
        })
        self.assertEqual(error, "")

    def test_excludes_closed_assigned_and_not_ready_issues(self):
        code, output, error = self.run_cli({
            CHILDREN: [issue(2, state="closed"),
                       issue(3, assignees=[{"login": "agent"}]),
                       issue(4, labels=[{"name": "needs-spec"}]), issue(8)],
            blockers(8): [],
        }, "--json")
        self.assertEqual((code, json.loads(output)["number"], error), (0, 8, ""))

    def test_requires_every_blocker_to_be_closed(self):
        code, output, error = self.run_cli({
            CHILDREN: [issue(9), issue(8), issue(3)],
            blockers(9): [issue(20, state="closed"), issue(21)],
            blockers(8): [issue(22, state="closed"), issue(23, state="closed")],
        }, "--json")
        self.assertEqual((code, json.loads(output)["number"], error), (0, 8, ""))

    def test_no_eligible_ticket_is_a_successful_empty_result(self):
        for children, dependencies in [([], {}),
                                       ([issue(2, state="closed")], {}),
                                       ([issue(9)], {blockers(9): [issue(20)]})]:
            for args in [(), ("--json",)]:
                with self.subTest(children=children, args=args):
                    code, output, error = self.run_cli({CHILDREN: children, **dependencies}, *args)
                    self.assertEqual((code, error), (0, ""))
                    if args:
                        self.assertIsNone(json.loads(output))
                    else:
                        self.assertEqual(output, "No eligible tickets found.\n")

    def test_api_failure_never_selects_a_ticket_or_reports_empty(self):
        for endpoint in [CHILDREN, blockers(9)]:
            for detail in ["HTTP 403: rate limit exceeded", "HTTP 404: Not Found",
                           "HTTP 500: server error"]:
                with self.subTest(endpoint=endpoint, detail=detail):
                    responses = {CHILDREN: [issue(9), issue(3)]}
                    responses[endpoint] = subprocess.CalledProcessError(
                        1, ["gh", "api"], output=json.dumps([issue(20, state="closed")]), stderr=detail)
                    code, output, error = self.run_cli(responses, "--json")
                    self.assertEqual((code, output), (1, ""))
                    self.assertIn(detail, error)
                    self.assertIn(endpoint.split("?")[0], error)

    def test_pagination_preserves_order_and_checks_all_blockers(self):
        code, output, error = self.run_cli({
            CHILDREN: json.dumps([issue(2, state="closed")]) + "\n" + json.dumps([issue(9), issue(3)]),
            blockers(9): json.dumps([issue(20, state="closed")]) + "\n" + json.dumps([issue(21)]),
            blockers(3): "[]\n",
        }, "--json")
        self.assertEqual((code, json.loads(output)["number"], error), (0, 3, ""))

    def test_invalid_responses_are_explicit_errors(self):
        for endpoint in [CHILDREN, blockers(9)]:
            for response in ["", "not json", "{}", "null", "[null]", "[{}]",
                             '[{"state": "unknown"}]', '[]\n{"message": "error"}']:
                with self.subTest(endpoint=endpoint, response=response):
                    responses = {CHILDREN: [issue(9)], blockers(9): []}
                    responses[endpoint] = response
                    code, output, error = self.run_cli(responses, "--json")
                    self.assertEqual((code, output), (1, ""))
                    self.assertIn("Scheduler error:", error)

    def test_invalid_eligibility_fields_cannot_make_ticket_ready(self):
        for changes in [{"assignees": None}, {"labels": None}, {"labels": [None]}]:
            with self.subTest(changes=changes):
                code, output, error = self.run_cli({CHILDREN: [issue(9, **changes)], blockers(9): []})
                self.assertEqual((code, output), (1, ""))
                self.assertIn("Scheduler error:", error)

    def test_human_output_and_cross_repository_sub_issue(self):
        child = issue(9, url="https://api.github.com/repos/example/other/issues/9",
                      html_url="https://github.com/example/other/issues/9")
        code, output, error = self.run_cli({
            CHILDREN: [child],
            "repos/example/other/issues/9/dependencies/blocked_by?per_page=100": [],
        })
        self.assertEqual((code, output, error),
                         (0, "#9: Task 9\nhttps://github.com/example/other/issues/9\n", ""))

    def test_missing_selected_issue_metadata_is_an_explicit_error(self):
        for field in ["number", "title", "url", "html_url"]:
            with self.subTest(field=field):
                child = issue(9)
                del child[field]
                code, output, error = self.run_cli({CHILDREN: [child], blockers(9): []})
                self.assertEqual((code, output), (1, ""))
                self.assertIn("Scheduler error:", error)

    def test_missing_cli_and_timeouts_are_explicit_errors(self):
        for failure in [FileNotFoundError("gh is not installed"),
                        subprocess.TimeoutExpired(["gh", "api"], 30)]:
            with self.subTest(failure=failure):
                code, output, error = self.run_cli({CHILDREN: failure}, "--json")
                self.assertEqual((code, output), (1, ""))
                self.assertIn("Scheduler error:", error)


if __name__ == "__main__":
    unittest.main()
