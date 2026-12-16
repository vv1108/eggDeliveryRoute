# 계란 배송 코스

## 실행

Node.js 18 이상이 필요합니다. 카카오맵 JavaScript 키는 장소 검색에 사용하고, 도로 거리 계산에는 카카오모빌리티 길찾기 API용 REST 키가 별도로 필요합니다.

1. 카카오디벨로퍼스에서 카카오맵 JavaScript 키가 활성화되어 있는지 확인하고, `내 애플리케이션 > 플랫폼 > Web`에 `http://localhost:8081`을 등록합니다. 도로 거리 계산을 사용하려면 REST API 키와 카카오모빌리티 길찾기 API 사용 권한도 필요합니다.
2. PowerShell에서 프로젝트 폴더로 이동한 뒤 아래 내용을 실행합니다. REST 키는 입력할 때 화면에 표시되지 않으며 소스 파일에 저장되지 않습니다.

```powershell
"1032853e6281bdefda66aadd094c026b"

# 1. 기존 8081 서버 종료
Get-NetTCPConnection -LocalPort 8081 -State Listen -ErrorAction SilentlyContinue |
ForEach-Object {
    Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
}

# 2. 프로젝트 폴더 이동
Set-Location "C:\Users\kslee\OneDrive\Desktop\egg"

# 3. Kakao REST API 키 입력
$key = Read-Host "Kakao REST API Key 입력" -AsSecureString

# 4. API 키 변환
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($key)

try {
    $env:KAKAO_REST_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr).Trim()

    # 5. API 키 확인
    if ([string]::IsNullOrWhiteSpace($env:KAKAO_REST_API_KEY)) {
        throw "Kakao API 키가 입력되지 않았습니다."
    }

    Write-Host "Kakao API 키 설정 완료" -ForegroundColor Green

    # 6. 서버 실행
    Write-Host "배송 코스 서버 시작..." -ForegroundColor Cyan
    node .\server.js

} finally {
    Remove-Item Env:KAKAO_REST_API_KEY -ErrorAction SilentlyContinue
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $key.Dispose()
}
```

브라우저에서 `http://localhost:8081/`을 엽니다. 기존 프로세스가 이미 8081 포트를 사용 중이면 해당 서버를 먼저 종료한 뒤 새 서버를 실행하세요. 키를 HTML이나 소스 파일에 저장하거나 다른 사람에게 공유하지 마세요. 환경변수는 해당 PowerShell 창에서만 유효하며, 창을 닫으면 새 창에서 다시 설정해야 합니다.

## 경로 계산

배송지 좌표로 카카오모빌리티 도로 거리 행렬을 조회하고, 출발지로 돌아오는 순환 경로의 방문 순서를 계산합니다. 16곳까지는 전체 순서를 정확히 탐색하고, 17~30곳은 계산 시간을 제한하기 위해 근사 최적화를 사용합니다. 모든 계산은 도로 거리(`DISTANCE`) 기준이며, 실시간 교통 최단 시간 기준은 아닙니다. 실행할 때 배송지 수에 따라 길찾기 API 요청이 여러 번 발생합니다.
