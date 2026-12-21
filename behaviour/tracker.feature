@UC-INBOX-008
Feature: Undo tracker adoption

  Scenario: Reverse a tracker placement
    Given I open a newly placed tracker item
    Then I see its destination instead of adoption instructions
    When I undo the placement
    Then the host receives one request for that tracker item
