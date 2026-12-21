@UC-INBOX-006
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

  Scenario: Pick an answer with a number key
    Given I open a question in a narrow Inbox
    When I press 1 outside the editor
    Then the host receives the choice without a separate dismissal

  Scenario: Typing and going back never send a choice
    Given I open a question in a narrow Inbox
    When I type digits and press Escape
    Then the list returns without sending anything
    When I open a question in a narrow Inbox
    Then the digits are still in my draft
    When I press Enter in the editor
    Then the digits are sent as text

  Scenario: Composition and modified keys leave the question alone
    Given I open a question in a narrow Inbox
    When I compose text and use modified or repeated digits
    Then no answer is sent and the question stays open

  Scenario: Two questions need an unambiguous target
    Given I open two questions in one conversation
    When I press 1 outside the editor
    Then no answer is sent and the question stays open
    When I press 2 on the second question
    Then only its second choice goes to the host

  Scenario: Write directly from an ordinary item
    Given I press Write on an item without a question
    When I type a message and press Enter
    Then the item stays open and only its conversation receives the message
