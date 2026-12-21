@UC-INBOX-004
Feature: Manage project notices

  Scenario: Decide whether notices should stay
    Given I read a request to keep a notice
    When I use Keep, Decline and End now
    Then the host sees the displayed revision for both decisions and refreshes the board

  Scenario: Send a draft to the author
    Given only one of two notices accepts replies
    When I draft a reply and reopen the notice
    Then the unsent draft remains
    When I send the reply
    Then the author receives my words and the editor closes
    When I reply again
    Then the reply starts blank

  Scenario: Restore notices from a module
    Given I open a Claude notice
    When I turn Claude notices off and the board updates
    Then the notice explains that sessions no longer hear it
    When I turn Claude notices back on
    Then the host receives the restore request

  Scenario: Post a notice about project files
    Given I start an empty notice
    When I describe a freeze outside the project
    Then the file warning prevents posting
    When I choose project sources and keep the notice
    Then the preview describes the files and duration without posting
    When I press Post
    Then the board gets one permanent notice and the next form starts empty
