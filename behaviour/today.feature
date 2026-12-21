@UC-INBOX-007
Feature: Catch up on work today

  Scenario: Read the daily log on demand
    Given a log with entries from today and yesterday
    Then the folded section reads no step records
    When I open Today
    Then only the current day appears and records start at midnight
