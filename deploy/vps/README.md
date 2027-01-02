# HRMS: z.com VPS ပေါ် deploy လုပ်နည်း

Web API၊ Mobile API၊ UI နဲ့ SQL Server ကို **VPS တစ်လုံးတည်း** ပေါ်မှာ run ပါတယ်။ AWS (EC2၊ RDS၊ S3/CloudFront) မလိုတော့ပါ။

| | |
|---|---|
| Site | `https://<IP-with-dashes>.sslip.io` (ဥပမာ `160.1.2.3` → `160-1-2-3.sslip.io`)၊ Let's Encrypt |
| UI | nginx `/var/www/hrms/current` (release တွေကို `/var/www/hrms/releases/` ထဲမှာ ထားပါတယ်) |
| Web API | `/api/` → systemd `hrms-api` (127.0.0.1:5000)၊ `/opt/hrms/api` |
| Mobile API | `/api/v1/` → systemd `hrms-mobile-api` (127.0.0.1:5001)၊ `/opt/hrms/mobile-api` |
| Database | SQL Server 2022 Express (Docker container `hrms-sql`၊ 127.0.0.1:1433 မှာပဲ ဖွင့်ထားပါတယ်)၊ data folder `/var/lib/hrms-mssql` |
| Mobile app APK | `/downloads/apex-hrms.apk` (login page QR) → `/var/www/hrms-downloads/apex-hrms.apk`။ `build-uat-apk.yml` က build တိုင်း အသစ်တင်ပါတယ် |
| Settings / secret | `/etc/hrms/hrms.env`၊ `hrms-mobile.env`၊ `mssql.env` (root ပဲ ဖတ်လို့ရ) |
| Backup | နေ့တိုင်း 02:30 မှာ `/var/lib/hrms-mssql/backup/` ထဲ `HR-*.bak` (database) နဲ့ `files-*.tar.gz` (upload file၊ key၊ `/etc/hrms`) ထုတ်ပြီး 7 ရက်စာ သိမ်းပါတယ်။ PC ကို `pull-backup.ps1` က နေ့တိုင်း ဆွဲယူပါတယ် |
| CI/CD | `uat_deploy` branch ကို push လုပ်ရင် `deploy-vps-api.yml`၊ `deploy-vps-mobile-api.yml`၊ `deploy-vps-ui.yml` တွေ run ပါတယ် |

## 0. ပြင်ဆင်ရန် (တစ်ကြိမ်ပဲ)

1. **z.com control panel:** VPS ရဲ့ security group / firewall မှာ port **22, 80, 443** ကို ဖွင့်ပါ
2. **SSH key နှစ်ခု:** ဒီ PC ရဲ့ `~/.ssh/` ထဲမှာ ရှိပြီးသားပါ
   - `hrms-vps`: admin သုံးဖို့ (root)
   - `hrms-vps-ci`: GitHub Actions သုံးဖို့ (`deploy` user)
3. Admin key ကို VPS ပေါ် ထည့်ပါ (root password ကို ဒီအဆင့်မှာ တစ်ကြိမ်ပဲ ရိုက်ရပါမယ်):
   ```powershell
   type $env:USERPROFILE\.ssh\hrms-vps.pub | ssh root@<IP> "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
   ```

## 1. Server setup

```powershell
cd C:\ApexCore\Apex_HRMS\HR\deploy\vps
scp -i $env:USERPROFILE\.ssh\hrms-vps -r server root@<IP>:/root/hrms-setup
scp -i $env:USERPROFILE\.ssh\hrms-vps $env:USERPROFILE\.ssh\hrms-vps-ci.pub root@<IP>:/root/hrms-setup/ci.pub
ssh -i $env:USERPROFILE\.ssh\hrms-vps root@<IP> "bash /root/hrms-setup/setup-vps.sh <IP> /root/hrms-setup/ci.pub"
```

ထပ် run လည်း ရပါတယ်။ ရှိပြီးသား `hrms.env`၊ SQL container နဲ့ certificate တွေကို မထိပါဘူး။ နောက်မှ ထပ်ထည့်တဲ့ setting (ဥပမာ `Employee__PhotoFolder`) ကိုတော့ ရှိပြီးသား `hrms.env` ထဲ backup ယူပြီး ထည့်ကာ run နေတဲ့ API တွေကို restart လုပ်ပါတယ်။ Script က လုပ်ပေးမယ့်အရာတွေကို `server/setup-vps.sh` ရဲ့ ထိပ်ဆုံးမှာ ရေးထားပါတယ်။

**Employee photo folder (setup လုပ်ပြီးသား VPS မှာ):** Employee profile photo upload (`POST /api/employees/{id}/photo`) က ပုံကို `/var/lib/hrms/employee-photos` (owner `hrms`၊ mode 700) ထဲ သိမ်းပါတယ်။ `hrms.env` ထဲမှာ `Employee__PhotoFolder` မရှိရင် API က read-only ဖြစ်တဲ့ release folder ထဲ သိမ်းဖို့ ကြိုးစားလို့ upload က 500 error ဖြစ်ပါတယ်။ ဒီ feature မပါခင်က setup လုပ်ထားတဲ့ VPS ဆိုရင် အပေါ်က command သုံးကြောင်းကို တစ်ခါ ပြန် run ပါ (folder ဖန်တီး၊ setting ထည့်၊ API restart)။ စစ်ရန်: `ssh -i $env:USERPROFILE\.ssh\hrms-vps root@<IP> "grep PhotoFolder /etc/hrms/hrms.env; ls -ld /var/lib/hrms/employee-photos"`။ Nightly backup က `/var/lib/hrms` တစ်ခုလုံးကို ယူလို့ ဓာတ်ပုံတွေ (personal data) ပါပြီးသားပါ။

## 2. Database

**(က) Database အသစ်** (schema အလွတ်)

Schema ကို publish လုပ်ပါ။ Script က tunnel ကို ကိုယ်တိုင်ဖွင့်ပြီး `sa` password ကို server ဆီက memory ထဲပဲ ယူပါတယ် (ရိုက်စရာ မလိုပါ)။ Review file ကို ဖတ်ပြီးမှ `yes` ရိုက်ပါ:
```powershell
cd C:\ApexCore\Apex_HRMS\HR\deploy\vps
powershell -ExecutionPolicy Bypass -File .\publish-schema.ps1
```
Database အလွတ်ပေါ် ပထမဆုံးအကြိမ် publish လုပ်တာ 15 မိနစ်လောက် ကြာပါတယ်။ Publish အတွက် သုံးနေတဲ့ tunnel ကို run နေတုန်း မပိတ်ပါနဲ့ (ပိတ်ရင် အားလုံး rollback ဖြစ်ပါတယ်)။
Post-deployment script က reference data (permission၊ role၊ default setting) ကိုပဲ ထည့်ပါတယ်။ ဝန်ထမ်းနဲ့ user တွေကို မထည့်ပါဘူး။

**(ခ) AWS RDS ပေါ်က data ကို ရွှေ့မယ်ဆိုရင်**

1. RDS ကနေ bacpac ထုတ်ပါ:
   ```powershell
   sqlpackage /Action:Export /SourceServerName:<RDS_ENDPOINT> /SourceDatabaseName:HR /SourceUser:<RDS_ADMIN_LOGIN> /SourceTrustServerCertificate:True /TargetFile:HR.bacpac
   ```
2. Tunnel (က-1) ကို ဖွင့်ပြီး import လုပ်ပါ:
   ```powershell
   sqlpackage /Action:Import /SourceFile:HR.bacpac /TargetServerName:"127.0.0.1,14330" /TargetDatabaseName:HR /TargetUser:sa /TargetTrustServerCertificate:True
   ```
3. EC2 ပေါ်က `/etc/hrms/hrms.env` ထဲမှာရှိတဲ့ **`Grievance__PseudonymKey`** ကို VPS ရဲ့ `/etc/hrms/hrms.env` ထဲ ကူးထည့်ပါ။ မကူးရင် အမည်မဖော်ဘဲ တင်ထားတဲ့ grievance တွေက တင်သူနဲ့ ချိတ်ဆက်မှု ပျက်ပါမယ်
4. EC2 ရဲ့ `/var/lib/hrms/` ထဲက file folder တွေ (`kpi-evidence`၊ `grievance-files`၊ `announcement-files`၊ `excel-uploads`၊ ရှိရင် `employee-photos`) ကို VPS ရဲ့ folder တူတူထဲ ကူးပါ။ ပြီးရင် owner ကို `chown -R hrms:hrms /var/lib/hrms` လုပ်ပါ

**ပြီးရင် (က/ခ နှစ်ခုလုံးအတွက်):** API ရဲ့ SQL login ကို ဆောက်ပါ။ Password ကို server ပေါ်မှာပဲ ထုတ်ပြီး `hrms.env` ထဲ ထည့်ပါတယ်။ ဘယ်မှာမှ မပြပါဘူး:
```powershell
ssh -i $env:USERPROFILE\.ssh\hrms-vps root@<IP> hrms-create-db-login
```

## 3. GitHub secrets

GitHub repo → **Settings → Secrets and variables → Actions → New repository secret** မှာ ထည့်ရမယ့် secret တွေ:

| Secret | တန်ဖိုး |
|---|---|
| `VPS_HOST` | VPS IP |
| `VPS_SSH_KEY` | `~/.ssh/hrms-vps-ci` (**private** key) ကို base64 စာကြောင်းတစ်ကြောင်းအဖြစ် ထည့်ပါ (စာကြောင်းများစွာကို paste လုပ်ရင် ပျက်တတ်ပါတယ်)။ အောက်က command ကို ကြည့်ပါ |
| `VPS_KNOWN_HOSTS` | `ssh-keyscan -t ed25519 <IP>` ရဲ့ output |
| `VPS_PORT` | SSH port 22 မဟုတ်မှ ထည့်ပါ |

`VPS_SSH_KEY` ကို clipboard ထဲ ကူးရန် (base64 စာကြောင်းတစ်ကြောင်း):
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\.ssh\hrms-vps-ci")) | Set-Clipboard
```

CI key က `hrms-deploy` (release တင်တာ) ကိုပဲ run လို့ရပါတယ်။ Shell ဝင်တာ၊ file ကူးတာ၊ တခြား command run တာ မလုပ်နိုင်ပါဘူး။

## 4. ပထမဆုံး deploy

GitHub → **Actions** မှာ **Deploy VPS API** → **Deploy VPS Mobile API** → **Deploy VPS UI** ကို အစဉ်လိုက် **Run workflow** (branch `uat_deploy`) လုပ်ပါ။ နောက်ပိုင်းမှာတော့ `uat_deploy` ကို push လုပ်ရုံပါပဲ:

| Push မှာ ပြောင်းထားတာ | Deploy ဖြစ်မယ့်အရာ |
|---|---|
| `api/**` | Web API (+ `api/src/**` ဆိုရင် Mobile API ပါ) |
| `mobile-api/**` | Mobile API |
| `ui/**` | UI |

API deploy တွေက build (warning 0)၊ test pass ဖြစ်မှ ဆက်လုပ်ပါတယ်။ Server ပေါ်မှာ checksum စစ်ပြီး `/health/ready` = 200 ဖြစ်မှ အောင်မြင်ပါတယ်။ မဖြစ်ရင် version အဟောင်းကို အလိုအလျောက် ပြန်ထားပါတယ်။

## 5. ပထမဆုံး admin (database အသစ်ဆိုရင်)

```powershell
ssh -t -i $env:USERPROFILE\.ssh\hrms-vps root@<IP> "bash -c 'set -a; . /etc/hrms/hrms.env; set +a; cd /opt/hrms/api; exec runuser -u hrms -- dotnet Apex.Hrms.Api.dll bootstrap-admin --email <email>'"
```

## 6. Mobile app (APK)

`uat_deploy` ကို `hr_employee_app/` (ဒါမှမဟုတ် workflow ဖိုင်) ပြောင်းထားတာ push လုပ်တိုင်း `.github/workflows/build-uat-apk.yml` က APK ကို build လုပ်ပါတယ်။ **Actions → Build UAT APK → Run workflow** နဲ့ လက်နဲ့လည်း run လို့ရပါတယ်။ APK က VPS ရဲ့ mobile API (`API_BASE_URL`) ကို ချိတ်ပြီး mock data မသုံးပါဘူး။ Build number က GitHub run number ဖြစ်လို့ build အသစ်ကို အဟောင်းပေါ် update တင်လို့ရပါတယ်။

Build တစ်ခုစီက:

- APK ကို run ရဲ့ artifact `hr-employee-app-uat` အဖြစ် ရက် ၃၀ ထားပါတယ်
- section 3 ရဲ့ `VPS_*` secret တွေနဲ့ VPS ရဲ့ `/downloads/apex-hrms.apk` (login page ရဲ့ QR) ကို တင်ပါတယ်။ Secret မရှိရင် run က fail ပါတယ်
- `ANDROID_KEYSTORE_*` secret တွေ ရှိရင် release key နဲ့ sign လုပ်ပါတယ်။ မရှိရင် runner ရဲ့ debug key နဲ့ sign လုပ်လို့ build တစ်ခုကို နောက်တစ်ခုပေါ် update တင်လို့ မရပါဘူး
- Firebase secret တွေ ရှိရင် Firebase App Distribution ရဲ့ `uat-testers` group ကို ပို့ပါတယ်။ မရှိရင် ဒီအဆင့်ကို ကျော်ပါတယ်

**Release key နဲ့ Firebase setup (optional၊ တစ်ကြိမ်ပဲ)**

1. **Release key:** keystore (`hrms-release.jks`) ကို repo အပြင်မှာ သိမ်းထားပါ။ ပျောက်သွားရင် tester တွေ app ကို uninstall လုပ်ပြီးမှ ပြန်တင်ရပါမယ်။ GitHub secret တွေ:
   - `ANDROID_KEYSTORE_BASE64`: keystore ကို base64 ပြောင်းထားတဲ့ တစ်ကြောင်း
   - `ANDROID_KEYSTORE_PASSWORD`: keystore နဲ့ key password (တူတူပါ)
   - `ANDROID_KEY_ALIAS`: `hrms`
2. **Firebase project:** https://console.firebase.google.com → **Add project** (Google Analytics မလိုပါ)
3. Project ထဲမှာ **Add app → Android**၊ package name `com.apexcore.hr_employee_app` ထည့်ပါ (app ရဲ့ applicationId)။ `google-services.json` download မလိုပါ။ **Project settings → General** က **App ID** (`1:…:android:…`) ကို secret `FIREBASE_APP_ID` အဖြစ် ထည့်ပါ
4. **Release & Monitor → App Distribution → Get started**၊ ပြီးရင် **Testers & Groups** မှာ group `uat-testers` (alias အတိအကျ) ဆောက်ပြီး tester တွေရဲ့ email ထည့်ပါ
5. **Service account:** **Project settings → Service accounts → Manage service account permissions** (Google Cloud console) → **Create service account** → role **Firebase App Distribution Admin** → **Keys → Add key → JSON**။ Download လုပ်ထားတဲ့ JSON ဖိုင်ရဲ့ အကြောင်းအရာ အားလုံးကို secret `FIREBASE_SERVICE_ACCOUNT_JSON` အဖြစ် ထည့်ပါ (`"type": "service_account"` ပါရပါမယ်၊ `google-services.json` မဟုတ်ပါ)။ ပြီးရင် ဖိုင်ကို ဖျက်ပါ
6. **Actions → Build UAT APK → Run workflow** (branch `uat_deploy`) နဲ့ စမ်းပါ

Tester တွေက Firebase က email ကို လက်ခံပြီး Firebase App Tester ကနေ (ဒါမှမဟုတ် email ထဲက link ကနေ) install လုပ်ရပါမယ်။ Android မှာ "Install unknown apps" ကို ခွင့်ပြုရပါမယ်။

## ကိုယ့် PC ကနေ database ကြည့်ခြင်း (SSMS)

1. ကိုယ်ပိုင် sysadmin login ကို တစ်ကြိမ် ဆောက်ပါ (username နဲ့ password ကို ကိုယ်တိုင် သတ်မှတ်ရပါမယ်။ password ကို ဘယ်မှာမှ မပြပါ):
   ```powershell
   cd C:\ApexCore\Apex_HRMS\HR\deploy\vps
   powershell -ExecutionPolicy Bypass -File .\create-admin-login.ps1
   ```
2. Tunnel ဖွင့်ပါ (window ကို ဖွင့်ထားပါ):
   ```powershell
   ssh -i $env:USERPROFILE\.ssh\hrms-vps -N -L 14330:127.0.0.1:1433 root@<IP>
   ```
3. SSMS: Server `127.0.0.1,14330`၊ SQL Server Authentication၊ Encryption Mandatory + ✔ Trust server certificate

`sa` password ကို ကြည့်စရာ မလိုပါ။ Script တွေ (`publish-schema.ps1`၊ backup၊ `hrms-create-db-login`) က server ဆီက ကိုယ်တိုင် ယူသုံးပါတယ်။

## Backup ကို PC ပေါ် ကူးခြင်း

`pull-backup.ps1` က VPS ရဲ့ နောက်ဆုံး backup (database + file/setting) ကို `%USERPROFILE%\HrmsBackup\<date>\` ထဲ ဆွဲယူပြီး 14 ရက်စာ သိမ်းပါတယ်။ Log: `HrmsBackup\pull-backup.log`။

```powershell
cd C:\ApexCore\Apex_HRMS\HR\deployps
powershell -ExecutionPolicy Bypass -File .\pull-backup.ps1            # အခု တစ်ကြိမ်
powershell -ExecutionPolicy Bypass -File .\pull-backup.ps1 -Register  # နေ့တိုင်း 10:00 (PC ပိတ်ထားရင် ဖွင့်တာနဲ့) Windows task
```

**Restore:** `.bak` ကို SSMS (tunnel) ကနေ RESTORE လုပ်ပါ။ `files-*.tar.gz` ကို server ပေါ်မှာ `tar -xzf ... -C /` နဲ့ ပြန်ထည့်ပြီး `systemctl restart hrms-api hrms-mobile-api` လုပ်ပါ။

## စစ်ရန်

- `https://<host>/health/ready` → `Healthy`
- `https://<host>/` → login page
- Server ပေါ်မှာ: `systemctl status hrms-api hrms-mobile-api`၊ `journalctl -u hrms-api -n 50`၊ `docker ps`
- Run နေတဲ့ version: `cat /opt/hrms/api/DEPLOYED_COMMIT`

## သတိထားရန်

- `files-*.tar.gz` ထဲမှာ database password နဲ့ `Grievance__PseudonymKey` ပါပါတယ်။ `%USERPROFILE%\HrmsBackup` ကို ကိုယ်တိုင်ပဲ ဖတ်လို့ရအောင် ထားပါ၊ မဝေပါနဲ့
- `/etc/hrms/*.env` ကို commit၊ chat၊ screenshot ထဲ မထည့်ပါနဲ့
- SQL Server Express မှာ database တစ်ခုကို 10 GB အထိပဲ သုံးလို့ရပါတယ်
- Mobile app (APK) က `.github/workflows/build-uat-apk.yml` ရဲ့ `API_BASE_URL` (`https://118-27-148-116.sslip.io/api/v1`) ကို ချိတ်ပါတယ်။ VPS ရဲ့ host (IP ဒါမှမဟုတ် domain) ပြောင်းမှပဲ အဲဒီ value ကို ပြောင်းရပါမယ်

## Push notification (FCM)

Web API က `app.Notification` ထဲ အသစ်ဝင်တာတွေကို ၁၅ စက္ကန့်တစ်ခါ ဖုန်းဆီ ပို့ပါတယ်။ Key မထည့်ထားရင် ပိတ်ထားပါတယ်။

**အစဉ်အတိုင်း လုပ်ရပါမယ်။** Schema မ publish ဘဲ API အသစ် deploy လုပ်ရင် notification ပါတဲ့ လုပ်ဆောင်ချက်တွေ (grievance၊ announcement publish) error ဖြစ်ပါမယ်။

1. **Schema publish** (`publish-schema.ps1`): `app.PushDevice` table၊ `app.Notification.PushedAtUtc` column။
2. **Server key:** Firebase console → Project settings → Service accounts → Generate new private key။ File ကို VPS မှာ `/etc/hrms/firebase-push.json` အဖြစ်ထားပြီး `chown root:hrms`၊ `chmod 640` လုပ်ပါ။ Git၊ chat ထဲ မထည့်ပါနဲ့။
3. `/etc/hrms/hrms.env` မှာ `Push__CredentialsFile=/etc/hrms/firebase-push.json` ထည့်ပါ။ Lock screen မှာ အကြောင်းအရာ မပြချင်ရင် `Push__HideContent=true` ပါ ထည့်ပါ။
4. `uat_deploy` သို့ push (API၊ mobile API deploy)။
5. **APK:** Firebase console မှ `google-services.json` ကို download လုပ်ပြီး base64 ပြောင်းကာ GitHub secret `GOOGLE_SERVICES_JSON_BASE64` ထည့်ပါ။ Local build အတွက် `hr_employee_app/android/app/google-services.json` (git-ignored)။

**iOS (နောက်မှ):** server ဘက် ပြင်စရာမလိုပါ။ Apple Developer account၊ Firebase မှာ APNs key upload၊ `ios/Runner/GoogleService-Info.plist`၊ Xcode မှာ Push Notifications capability၊ Mac build လိုပါတယ်။
