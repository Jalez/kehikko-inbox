@UC-INBOX-003
Feature: Undo a section dismissal

  Scenario: Undo in the original project
    Given two requests from another project
    When I dismiss the section
    Then that project receives the dismissal and Undo appears
    When I undo the dismissal
    Then the same project gets the undo request
