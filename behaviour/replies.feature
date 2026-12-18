Feature: Answering a conversation from the Inbox
  Scenario: Press a suggestion in a narrow Inbox
    Given I open a question in a narrow Inbox
    Then only this item, Back and both ways to reply are shown
    When I press the suggestion
    Then the host receives the choice without a separate dismissal
    And the closed question disappears

  Scenario: Keep a declined reply until the question changes
    Given I open a question in a narrow Inbox
    When I type a reply and the host declines it
    Then I see the reason and my draft
    When I go back and reopen the question
    Then my words remain
    When a replacement arrives under the same key
    Then the answer field is empty

  Scenario: Write without answering
    Given I open a question in a narrow Inbox
    When I write a separate message from the footer
    Then only that session receives the message and the question stays
