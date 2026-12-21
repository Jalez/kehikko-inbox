@UC-INBOX-001
Feature: Read and act on activity

  Scenario: See only activity in Auth
    Given I open Auth with local and unrelated items
    Then I see local work and a count for other projects

  Scenario: Go to two different projects
    Given I have a request here and one elsewhere
    When I open the local destination
    And I go to the other project from its row
    Then only the second request names the other project

  Scenario: Dismiss a request while work continues
    Given a request beside a running task
    When I dismiss the request
    Then only the request is dismissible and dismissed

  Scenario: Manage muted modules
    Given Claude is visible and Codex is muted
    When I mute Claude and restore Codex
    Then the host gets both preferences in order

  Scenario: Mark local work as seen
    Given finished work in Auth
    When I mark finished work as seen
    Then the request is limited to this space

  Scenario: Forget earlier activity
    Given I have earlier activity
    Then history has not been loaded yet
    When I open Earlier and forget a row and the displayed history
    Then the first page and both forget requests use the displayed scope

  Scenario: Follow the host shortcut
    Given the second request is next
    When I invoke Next
    Then the second request opens and is highlighted

  Scenario: Read before navigating in a compact Inbox
    Given a compact Inbox showing a question and a running task
    When I expand the top item
    Then I can read it without opening its destination
    When I collapse and reopen it and press Go
    Then the host opens the question
