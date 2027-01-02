## MODIFIED Requirements

### Requirement: Only server tools use the server

A file SHALL be sent to the server only by a tool the catalogue marks "Server" that this site does not run in the browser. The seven converters of Office files and saved web pages SHALL never send one. The server MUST NOT be built before phase 2, and the 17 launch tools run in the browser. (SPEC.md: Architecture and tech stack; Build phases; Tool catalogue)

#### Scenario: A browser tool runs

- **WHEN** any tool that runs in the browser runs
- **THEN** no request goes to the conversion server

#### Scenario: The launch site is built

- **WHEN** the phase 1 site is built
- **THEN** it needs no conversion server to work

### Requirement: Web page to PDF network access waits for the owner

Web page to PDF takes a page the visitor has saved, in the browser, and SHALL fetch nothing. A form of it that takes a web address SHALL NOT be built until the owner decides how it is given network access, as `SPEC.md` also asks conversions to run with no outbound network. (SPEC.md: Server tools, Isolation and Web page to PDF)

#### Scenario: A saved page is converted

- **WHEN** a saved page naming pictures, styles and frames by address is converted
- **THEN** no request is made for any of them

#### Scenario: Web page to PDF is proposed

- **WHEN** a change proposes a Web page to PDF that fetches a page from a web address
- **THEN** the change states how it fetches pages without giving document conversions outbound network, and the owner is asked to approve it

### Requirement: Web page to PDF refuses internal addresses

A form of Web page to PDF that takes an address SHALL accept only public `http` and `https` addresses. It SHALL refuse private, loopback and link-local ranges after resolving the name, and SHALL refuse redirects into them. (SPEC.md: Server tools)

#### Scenario: A loopback or private address is given

- **WHEN** a visitor asks for `http://127.0.0.1/`, `http://[::1]/` or a name that resolves to a private address
- **THEN** the server refuses the job

#### Scenario: A link-local address is given

- **WHEN** a visitor asks for `http://169.254.169.254/`
- **THEN** the server refuses the job

#### Scenario: Another scheme is given

- **WHEN** a visitor asks for `file:///etc/passwd` or an `ftp` address
- **THEN** the server refuses the job

#### Scenario: A public page redirects inward

- **WHEN** a public address redirects to a private address
- **THEN** the server refuses to follow and the job fails with a clear message
