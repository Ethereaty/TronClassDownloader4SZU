# Contributing

## Report a problem

Search existing issues first. Include the browser version, Tampermonkey version, script version, page type, steps to reproduce, expected behavior and actual behavior. Remove sensitive information from error messages and screenshots.

Do not share account details, passwords, cookies, student IDs, course lists, temporary download links or protected course materials. For private reports, see the [security policy](SECURITY.md).

## Submit a change

1. Fork the repository and branch from `main`.
2. Keep unrelated formatting out of the change.
3. Update the script version and [change log](CHANGELOG.md) for a software release.
4. Run `npm test` locally. Check the relevant workflow with your own authorized material.
5. Open a pull request describing the problem, solution and checks.

Keep the domain scope narrow. Respect the permissions returned by the platform. Explain new network requests. Do not add credential storage, automatic login, access-control bypasses or transfers of user data to other services.
