"""Exercise two connections to the synthetic G33 database in the CI container."""

import os
import re
import select
import subprocess
import time


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def psql(container_id, application):
    return [
        "docker", "exec", "-i", "-e", f"PGAPPNAME={application}",
        "-e", "PGOPTIONS=-c statement_timeout=12000 -c idle_in_transaction_session_timeout=15000",
        container_id, "psql", "-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1",
        "-U", "g33_fixture", "-d", "g33_disposable",
    ]


def observe(container_id, sql):
    return subprocess.check_output(
        [*psql(container_id, "g33-observer"), "-c", sql], text=True, timeout=8
    ).strip()


def wait_for_holder_lock(container_id, holder_pid):
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        blocked = observe(container_id, f"""
            SELECT EXISTS (
              SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database()
                AND application_name = 'g33-waiter'
                AND {holder_pid} = ANY (pg_blocking_pids(pid))
            );
        """)
        if blocked == "t":
            return
        time.sleep(0.1)
    raise AssertionError("PostgreSQL never reported the waiter blocked by the holder")


def verify_concurrent_change(container_id, version, active_before, confirm_holder):
    scenario = "commit" if confirm_holder else "rollback"
    target_active = "false" if active_before else "true"
    expected_winner = "holder" if confirm_holder else "waiter"
    expected_waiter_result = "f" if confirm_holder else "t"
    finish = "COMMIT" if confirm_holder else "ROLLBACK"

    with subprocess.Popen(
        psql(container_id, "g33-holder"),
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
    ) as holder:
        holder.stdin.write(rf"""
            BEGIN ISOLATION LEVEL READ COMMITTED;
            SELECT g33_owner_lab.require_fixture(
              g33_owner_lab.apply_fixture_change(
                '{scenario}-holder-event', '{scenario}-holder', {version},
                {target_active}, 'synthetic concurrent change'
              ), 'holder accepted'
            ) AS assertion_result \gset
            SELECT pg_backend_pid();
        """)
        holder.stdin.flush()
        readable, _, _ = select.select([holder.stdout], [], [], 8)
        require(readable, "holder did not report its backend PID")
        holder_pid = int(holder.stdout.readline())

        waiter_sql = f"""
            BEGIN ISOLATION LEVEL READ COMMITTED;
            SELECT g33_owner_lab.apply_fixture_change(
              '{scenario}-waiter-event', '{scenario}-waiter', {version},
              {target_active}, 'synthetic concurrent change'
            );
            COMMIT;
        """
        with subprocess.Popen(
            [*psql(container_id, "g33-waiter"), "-c", waiter_sql],
            stdout=subprocess.PIPE, text=True,
        ) as waiter:
            try:
                wait_for_holder_lock(container_id, holder_pid)
                visible = observe(container_id, f"""
                    SELECT version = {version} AND active IS {'TRUE' if active_before else 'FALSE'}
                    FROM g33_owner_lab.fixture_owner;
                """)
                pending = observe(container_id, f"""
                    SELECT
                      (SELECT count(*) FROM g33_owner_lab.fixture_receipts
                       WHERE request_id IN ('{scenario}-holder', '{scenario}-waiter')) +
                      (SELECT count(*) FROM g33_owner_lab.fixture_audit
                       WHERE request_id IN ('{scenario}-holder', '{scenario}-waiter'));
                """)
                require(visible == "t" and pending == "0", "uncommitted changes became visible")
            finally:
                holder.communicate(f"{finish};\n", timeout=8)
            require(holder.returncode == 0, "holder session failed")
            output, _ = waiter.communicate(timeout=8)
            require(
                waiter.returncode == 0 and output.strip() == expected_waiter_result,
                f"unexpected waiting transaction result for {scenario}",
            )

    winner = f"{scenario}-{expected_winner}"
    stored = observe(container_id, f"""
        SELECT
          (SELECT version = {version + 1} AND active IS {target_active}
           FROM g33_owner_lab.fixture_owner) AND
          (SELECT array_agg(request_id) = ARRAY['{winner}']
           FROM g33_owner_lab.fixture_receipts
           WHERE request_id IN ('{scenario}-holder', '{scenario}-waiter')) AND
          (SELECT array_agg(request_id) = ARRAY['{winner}'] AND
                  bool_and(old_version = {version} AND new_version = {version + 1})
           FROM g33_owner_lab.fixture_audit
           WHERE request_id IN ('{scenario}-holder', '{scenario}-waiter'));
    """)
    require(stored == "t", f"wrong binding, receipt or audit after {scenario}")
    print(f"G33 PG17 CONCURRENCY PASS {scenario}: waiting result and one committed change")



def verify_missing_acknowledgment(container_id):
    # Discard the response at the application boundary after submitting the change.
    command = "SELECT g33_owner_lab.apply_fixture_change('ack-event','ack-request',4,true,'grant')"
    subprocess.run([*psql(container_id, "g33-unacknowledged"), "-c", command],
                   stdout=subprocess.DEVNULL, check=True, timeout=8)
    reconciled = observe(container_id, """
        SELECT count(*) = 1 FROM g33_owner_lab.fixture_receipts r
        JOIN g33_owner_lab.fixture_audit a USING (request_id)
        WHERE r.request_id = 'ack-request' AND r.event_id = 'ack-event'
          AND a.subject = 'synthetic-subject' AND a.old_version = 4
          AND a.new_version = 5 AND a.new_active AND a.detail = 'grant';
    """)
    require(reconciled == "t", "missing acknowledgment could not be reconciled")
    require(observe(container_id, command) == "f", "retry unexpectedly reapplied change")
    require(observe(container_id, """
        SELECT version = 5 AND active AND
          (SELECT count(*) FROM g33_owner_lab.fixture_audit WHERE request_id = 'ack-request') = 1
        FROM g33_owner_lab.fixture_owner WHERE subject = 'synthetic-subject';
    """) == "t", "retry changed the reconciled result")
    print("G33 PG17 PASS missing acknowledgment reconciled once")

if __name__ == "__main__":
    fixture_container = os.environ.get("FIXTURE_CONTAINER", "")
    require(re.fullmatch(r"[0-9a-f]{64}", fixture_container), "missing CI service container ID")
    verify_concurrent_change(fixture_container, version=2, active_before=False, confirm_holder=True)
    verify_concurrent_change(fixture_container, version=3, active_before=True, confirm_holder=False)
    verify_missing_acknowledgment(fixture_container)
