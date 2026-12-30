# Offline support

## ADDED Requirements

### Requirement: Offline support is off unless a build asks for it
A build SHALL carry a service worker only when `PDFKARO_OFFLINE` is `on`. With it unset, the build SHALL have no service worker and no script for one.

#### Scenario: An ordinary build
- **WHEN** the site is built with no setting
- **THEN** no page names `offline.js` and there is no `sw.js`

#### Scenario: A mistyped setting
- **WHEN** the setting is anything but `on` or `remove`
- **THEN** the build stops

### Requirement: A tool used once works with no connection
In a build with offline support, a tool page that was opened and used SHALL open and do its job again with no connection.

#### Scenario: The server is gone
- **WHEN** a visitor merged files once, and the server then stops
- **THEN** the page opens and merges files again

### Requirement: Only the site's own files are kept
The service worker SHALL keep only files its build lists, asked for by a plain `GET` with no query. It SHALL NOT keep or see a visitor's file, its name or its words.

#### Scenario: After a job
- **WHEN** a job has finished
- **THEN** every kept address is in the build's list

### Requirement: Updates and removal
A new build's worker SHALL delete the old copies. A build made with `remove` SHALL delete the copies and the worker.

#### Scenario: Removed
- **WHEN** a visitor's browser fetches the removing worker
- **THEN** no copy and no worker is left
