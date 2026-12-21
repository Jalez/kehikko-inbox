@UC-INBOX-005
Feature: Keep a proposal in another project

  Scenario: Read the board only when opening its proposal
    Given a proposal from Portal
    When I open the proposal
    Then the Inbox reads the Portal board
    When I keep the proposed notice
    Then Portal receives the decision for that revision
