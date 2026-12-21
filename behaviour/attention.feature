@UC-INBOX-002
Feature: Choose what needs attention

  Scenario: Check a quiet module before acting
    Given an unanswered prompt from a stopped module
    When I read the prompt
    Then I see a freshness warning and no answer editor

  Scenario: Follow an offer without marking unrelated work seen
    Given an offer and another finished item
    When I press Take me there
    Then only the offer opens

  Scenario: Unfold finished work
    Given a finished job and a new request
    When I unfold Finished
    Then only the finished job is marked seen
