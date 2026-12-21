@UC-INBOX-009
Feature: Act on a request without a conversation

  Scenario: Open a review after nested adoption
    Given a review request has no owner
    When it is adopted into Parent then Child and the record refreshes
    Then I can open the review and visit Child separately without answering

  Scenario: Answer a step while no agent is available
    Given a waiting step has no conversation
    When I answer the question in Inbox
    Then I see my saved answer pending after reload
    And I see delivery when a fallback agent receives it

  Scenario: Open an external task on a fresh press
    Given an external task is next
    When the host signals Next
    Then only my press opens the task
