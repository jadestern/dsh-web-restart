# Web restart

English · [한국어](README.ko.md)

A restart button at the right end of the sidebar More row. That row shrinks to its label instead of spanning the sidebar.

Click it once. The button counts down from 5 and then restarts the `dsh-web` user service. Click it again before the countdown ends to cancel. This restarts the web GUI, not the computer. The agent has no tool that can press it.

The wait runs in its own systemd user unit, so it still happens if this process stops. Cancelling stops only that waiting unit.

## Install

From **Plugins → Add plugin**:

```text
github:jadestern/dsh-web-restart
```

Or install it from the [DSH plugin index](https://github.com/jadestern/dsh-plugins). Refresh the page after installation.

Requires systemd `--user`, and `/usr/bin/systemd-run`. The default command is:

```text
/usr/bin/systemctl --user restart dsh-web.service
```

`delaySeconds` (1–300) and `command` (an argument list, not a shell line) live on the plugin config. The page cannot replace the command.

## Test

```sh
npm test
```
