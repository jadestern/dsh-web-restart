# 웹 재시작

[English](README.md) · 한국어

사이드바 더보기 줄의 오른쪽 끝에 재시작 버튼을 둡니다. 더보기는 사이드바 전체를 차지하지 않고 글자 너비만큼만 늘어납니다.

한 번 누르면 5초를 센 뒤 `dsh-web` 사용자 서비스를 재시작합니다. 카운트가 끝나기 전에 다시 누르면 취소됩니다. 컴퓨터를 재부팅하지 않고 웹 GUI만 다시 띄웁니다. 에이전트에는 이 버튼을 누르는 도구가 없습니다.

대기는 별도 systemd 사용자 유닛에서 돌아가므로, 이 프로세스가 멈춰도 예약은 유지됩니다. 취소는 그 대기 유닛만 멈춥니다.

## 설치

**플러그인 → 플러그인 추가**에 아래 주소를 입력합니다.

```text
github:jadestern/dsh-web-restart
```

또는 [DSH 플러그인 인덱스](https://github.com/jadestern/dsh-plugins/blob/main/README.ko.md)에서 설치할 수 있습니다. 설치 후 페이지를 새로고침하세요.

systemd `--user`와 `/usr/bin/systemd-run`이 필요합니다. 기본 명령은 다음과 같습니다.

```text
/usr/bin/systemctl --user restart dsh-web.service
```

대기 시간 `delaySeconds`(1–300)와 인자 목록 `command`는 플러그인 설정입니다. 셸 한 줄이 아니며, 페이지에서 명령을 바꿀 수 없습니다.

## 테스트

```sh
npm test
```
