# HRMS UAT: Database ဆောက်ပြီး API နဲ့ ချိတ်နည်း

| | |
|---|---|
| Database server | RDS `core-uat-db` (SQL Server Express 2019): `<RDS_ENDPOINT>,1433` (`uat.local.env` ထဲမှာ) |
| Database name | `HR` |
| API server | Core-UAT-API `<API_HOST>` (Swagger: https://<API_HOST>/swagger) |
| Schema source | `HR DBPJ/` in this repo (SQL Server 2019 target) |
| Scripts | this folder, `deploy/uat/` |

ဒီ script တွေကို **ကိုယ်တိုင် အစဉ်လိုက် run ရပါမယ်**။ Password တွေကို run တဲ့အချိန်မှ ရိုက်ထည့်ရမှာဖြစ်ပြီး ဘယ် file ထဲမှာမှ မသိမ်းပါဘူး။

**ပထမဆုံး:** `uat.local.env.example` ကို `uat.local.env` အဖြစ် copy ကူးပြီး ကိုယ့် UAT ရဲ့ တန်ဖိုးတွေ (RDS endpoint၊ master login၊ security group၊ API host) ဖြည့်ပါ။ အဲ့ file ကို git က ignore လုပ်ထားလို့ **repo ထဲ ဘယ်တော့မှ မဝင်ပါဘူး**။ Endpoint နဲ့ login name ကို GitHub ပေါ် မရောက်အောင် ခွဲထားတာပါ။ ဒီ README ထဲက `<RDS_ENDPOINT>`၊ `<API_HOST>` စတဲ့ placeholder တွေကို အဲ့ file ထဲက တန်ဖိုးတွေနဲ့ အစားထိုး ဖတ်ပါ။

---

## Step 1: Database ဆောက်ပြီး schema publish လုပ်ခြင်း (ကိုယ့် PC ကနေ)

**လိုအပ်ချက်များ**
- .NET SDK 8 ဒါမှမဟုတ် အသစ်
- ကိုယ့် PC ရဲ့ public IP ကို RDS security group `<RDS_SECURITY_GROUP>` က port 1433 မှာ ခွင့်ပြုထားရပါမယ်
- RDS master login (`<RDS_ADMIN_LOGIN>`) ရဲ့ password

```powershell
cd C:\ApexCore\Apex_HRMS\HR\deploy\uat
powershell -ExecutionPolicy Bypass -File .\1-publish-schema.ps1
```

Script က ဒါတွေကို အစဉ်လိုက် လုပ်ပါမယ်:
1. SqlPackage မရှိရင် install လုပ်ပါမယ် (`dotnet tool install -g microsoft.sqlpackage`)
2. DB project ကို build လုပ်ပါမယ်
3. RDS master login (`<RDS_ADMIN_LOGIN>`) password ကို မေးပါမယ်
4. ဘာတွေ ပြောင်းမလဲ ပြတဲ့ review script `HR-deploy-<time>.sql` ကို ထုတ်ပေးပါမယ်။ **ဒီအဆင့်မှာ database ကို ဘာမှ မပြောင်းသေးပါဘူး**
5. **Review file ကို ဖတ်ပြီးမှ** `yes` ရိုက်ပါ။ `HR` database မရှိသေးရင် ဆောက်ပြီး schema နဲ့ seed data ကို ထည့်ပါမယ်

Publish setting တွေ: `BlockOnPossibleDataLoss=True` (data ပျက်နိုင်တဲ့ ပြောင်းလဲမှုတွေကို ရပ်ပါတယ်)၊ `DropObjectsNotInSource=False` (project ထဲမှာ မပါတဲ့ object တွေကို မဖျက်ပါဘူး)။

## Step 2: API အတွက် SQL login ဆောက်ခြင်း (SSMS)

1. SSMS မှာ RDS master login (`<RDS_ADMIN_LOGIN>`) နဲ့ ချိတ်ပါ။ **Encryption: Mandatory**၊ **Trust server certificate** ကို ✔ လုပ်ပါ
2. `2-create-api-login.sql` ကို ဖွင့်ပါ
3. `<STRONG-PASSWORD>` ကို password အသစ်နဲ့ အစားထိုးပါ
   - 20 လုံးနဲ့ အထက် ရှိရပါမယ်
   - `;` `'` `"` နဲ့ space မပါရပါ
   - Password manager ထဲ သိမ်းထားပါ
4. **Execute** လုပ်ပါ။ နောက်ဆုံး query က `hrms_api_uat | hrms_api` ဆိုတဲ့ row တစ်ကြောင်း ပြရပါမယ်
5. File ကို password မပါဘဲ ပြန်သိမ်းပါ (ဒါမှမဟုတ် save မလုပ်ပါနဲ့)

API က RDS master login (`<RDS_ADMIN_LOGIN>`) နဲ့ မချိတ်ရပါဘူး။ `hrms_api` role မှာ data ဖတ်/ရေး ခွင့်ပဲ ရှိပါတယ်။ Table ဆောက်တာ၊ ပြင်တာ (DDL) မလုပ်နိုင်ပါဘူး။

## Step 3: API ကို database နဲ့ ချိတ်ခြင်း (API server ပေါ်မှာ)

Server ကို SSH နဲ့ ဝင်လို့ရတာ server ရဲ့ security group က ခွင့်ပြုထားတဲ့ IP ကနေပဲ ရပါတယ်။

```powershell
scp -i "$env:USERPROFILE\.ssh\hrms-ec2" C:\ApexCore\Apex_HRMS\HR\deploy\uat\3-connect-api.sh ubuntu@<API_HOST>:
ssh -i "$env:USERPROFILE\.ssh\hrms-ec2" ubuntu@<API_HOST>
RDS_ENDPOINT=<RDS_ENDPOINT> bash 3-connect-api.sh   # or run without it and type the endpoint when asked
```

Script က ဒါတွေကို လုပ်ပါမယ်:
1. Amazon RDS CA certificate တွေကို install လုပ်ပါမယ်။ ဒါကြောင့် API က RDS certificate ကို အမှန်တကယ် စစ်ပြီးမှ ချိတ်ပါတယ် (`TrustServerCertificate=False`)
2. `hrms_api_uat` password ကို မေးပြီး `/etc/hrms/hrms.env` (root ပဲ ဖတ်လို့ရ) ထဲ ထည့်ပါမယ်။ File အဟောင်းကို `.bak-<time>` အဖြစ် backup လုပ်ထားပါမယ်
3. API ကို restart လုပ်ပြီး `/health/ready` က **200** ဖြစ်တဲ့အထိ စောင့်ပါမယ်
4. ပထမဆုံး HR Administrator ကို ဆောက်ပါမယ် (`bootstrap-admin`)
   - Target database ကို ပြမှာမို့ မှန်မှ `yes` ရိုက်ပါ
   - Password ကို နှစ်ခါ ရိုက်ရပါမယ်

Admin account ကိုပဲ သီးသန့် ဆောက်ချင်ရင် (ဥပမာ step 3 ကို run ပြီးသားဆိုရင်) `4-create-admin.sh` ကို သုံးပါ:
```powershell
scp -i "$env:USERPROFILE\.ssh\hrms-ec2" .\4-create-admin.sh ubuntu@<API_HOST>:
ssh -t -i "$env:USERPROFILE\.ssh\hrms-ec2" ubuntu@<API_HOST> "bash 4-create-admin.sh"
```
Ubuntu 26.04 ရဲ့ `sudo` (sudo-rs) က `sudo -E` ကို လျစ်လျူရှုလို့ script တွေက `runuser -u hrms` ကို သုံးထားပါတယ်။

## (Optional) Sample data ထည့်ခြင်း: data အားလုံး အတုပါ

SSMS မှာ RDS master login (`<RDS_ADMIN_LOGIN>`) နဲ့ `HR` database ကို ရွေးပြီး ဒီအစဉ်အတိုင်း Execute လုပ်ပါ:
1. `uat-seed\seed-organization-employees.sql`: company 3၊ department 11၊ ဝန်ထမ်း 60 စသည်
2. `uat-seed\seed-modules.sql`: leave၊ attendance၊ payroll၊ recruitment၊ KPI နဲ့ grievance

ဒီ file တွေက `docs/test-data/sql` ထဲက file တွေရဲ့ UAT copy ပါ။ မူရင်း file တွေက ကိုယ့်စက်ပေါ်က database (local) မှာပဲ run လို့ ရပါတယ်။ UAT copy မှာ "local server only" guard ကို ဒီ guard တွေနဲ့ အစားထိုးထားပါတယ်:
- File 1 က ဝန်ထမ်းနဲ့ company **တစ်ခုမှ မရှိတဲ့** database မှာပဲ run လို့ ရပါတယ်
- File 2 က **sample ဝန်ထမ်း 60 ယောက်ပဲ** ရှိတဲ့ database မှာပဲ run လို့ ရပါတယ်

ဒါကြောင့် data အစစ် ထည့်ပြီးသား database မှာ run မိရင် ငြင်းပါမယ်။ Script တစ်ခုချင်းစီက transaction တစ်ခုတည်းနဲ့ run လို့ error တက်ရင် အားလုံး rollback ဖြစ်ပါတယ်။

## ပြီးရင် စစ်ရန်

- https://<API_HOST>/health/ready → `Healthy`
- https://<API_HOST>/swagger မှာ:
  1. `GET /api/auth/antiforgery`
  2. `POST /api/auth/login` (step 3 က admin account နဲ့)
  3. `GET /api/auth/me` → admin user ပြရပါမယ်

## API ကို အလိုအလျောက် deploy လုပ်ခြင်း (GitHub Actions)

Step 1–3 ကို တစ်ကြိမ်ပဲ လုပ်ရပါတယ်။ အဲ့ဒီနောက်ပိုင်း API code ပြောင်းရင် **`uat_deploy_ui` ကို push လုပ်ရုံပါပဲ**:

| Push မှာ ပြောင်းထားတာ | ဖြစ်မယ့်အရာ |
|---|---|
| `api/**` | `deploy-uat-api.yml` က API ကို build → test → EC2 ပေါ် deploy လုပ်ပါတယ် |
| `ui/**` | `deploy-uat-ui.yml` က UI ကို S3 + CloudFront ပေါ် deploy လုပ်ပါတယ် |
| တခြား file တွေပဲ (`docs/` စသည်) | Deploy မလုပ်ပါ |

API deploy မှာ ဖြစ်တဲ့ အဆင့်တွေ:
1. Build (warning 0 ဖြစ်ရမယ်) နဲ့ test အားလုံး pass ဖြစ်မှ ဆက်လုပ်ပါတယ်
2. Release ကို private S3 bucket ပေါ် တင်ပြီး SSM ကနေ server ကို `/usr/local/sbin/hrms-deploy-api` (source: `server/hrms-deploy-api`) run ခိုင်းပါတယ်
3. Server က checksum စစ်ပြီး version အဟောင်းကို `/opt/hrms/api.prev` အဖြစ် backup လုပ်ပါတယ်။ ပြီးရင် version အသစ်ကို ထည့်ပြီး restart လုပ်ပါတယ်
4. **`/health/ready` = 200 (database ချိတ်မိ) ဖြစ်မှ အောင်မြင်ပါတယ်**။ မဖြစ်ရင် version အဟောင်းကို အလိုအလျောက် ပြန်ထားပြီး workflow က fail ပြပါတယ်

`/etc/hrms/hrms.env` (connection string၊ secret) နဲ့ `appsettings.Production.json` ကို deploy က **ဘယ်တော့မှ မထိပါဘူး**။ ဒါကြောင့် database ချိတ်ဆက်မှု ဆက်ရှိနေပါတယ်။

ဘယ် version run နေလဲ ကြည့်ချင်ရင် server ပေါ်မှာ `sudo cat /opt/hrms/api/DEPLOYED_COMMIT` ကို run ပါ။ Manual redeploy လုပ်ချင်ရင် GitHub → Actions → **Deploy UAT API** → **Run workflow** ကို နှိပ်ပါ။

`server/hrms-deploy-api` ကို ပြင်ရင် server ပေါ်မှာလည်း ပြန် install လုပ်ရပါမယ် (`/usr/local/sbin/hrms-deploy-api`၊ root၊ 755)။ `server/ssm-document-HRMS-DeployApi.json` ကို ပြင်ရင်လည်း `aws ssm update-document` နဲ့ document ကို update လုပ်ရပါမယ်။

## ပြဿနာ ဖြေရှင်းနည်း

| ပြဿနာ | ဖြေရှင်းနည်း |
|---|---|
| Step 1 မှာ timeout | ကိုယ့် IP ပြောင်းသွားတာ ဖြစ်နိုင်ပါတယ် (VPN)။ https://checkip.amazonaws.com မှာ ကြည့်ပြီး security group ထဲ ထည့်ပါ |
| `/health/ready` = 503 | `sudo journalctl -u hrms-api -n 50` ကို ကြည့်ပါ။ Login failed ဆိုရင် password မှားနေတာ၊ ဒါမှမဟုတ် step 2 မ run ရသေးတာ ဖြစ်ပါတယ် |
| Certificate error | Step 3 ရဲ့ CA install အဆင့် ပျက်သွားတာပါ။ `sudo rm /usr/local/share/ca-certificates/rds/.installed` လုပ်ပြီး script ကို ပြန် run ပါ |
| Rollback | `/etc/hrms/hrms.env.bak-*` ကို ပြန်ကူးပြီး `sudo systemctl restart hrms-api` လုပ်ပါ |

## သတိထားရန်

- UAT အတွက်ပဲ ဖြစ်ပါတယ်။ **ဝန်ထမ်း data အစစ် မထည့်ပါနဲ့** (malware scan နဲ့ backup policy မရှိသေးလို့ပါ)
- Developer တိုင်းကို login သီးသန့် ပေးပါ။ RDS master login (`<RDS_ADMIN_LOGIN>`) password ကို မဝေပါနဲ့
- UAT ပြီးရင် RDS public access ကို ပြန်ပိတ်ပါ:
  `aws rds modify-db-instance --region ap-southeast-1 --db-instance-identifier core-uat-db --no-publicly-accessible --apply-immediately`

## Mobile API (CI/CD)

Mobile API (`mobile-api/`) ကို web API နဲ့ server တစ်ခုတည်းမှာ `127.0.0.1:5001` (systemd `hrms-mobile-api`) နဲ့ run ပါတယ်။
Phone app က `https://<API_HOST_SSLIP>/api/v1` ကို ချိတ်ပါတယ် (Let's Encrypt cert, CloudFront header မလိုပါ)။

**တစ်ကြိမ်ပဲ (ကိုယ့် PC ကနေ, `aws login` ဝင်ပြီး):**
```powershell
cd C:\ApexCore\Apex_HRMS\HR\deploy\uat
powershell -ExecutionPolicy Bypass -File .\5-setup-mobile-api.ps1
```
Script က:
1. Deploy role `apex-hrms-uat-api-deploy` ကို `mobile-api/` upload နဲ့ SSM document `HRMS-DeployMobileApi` run ခွင့် ထပ်ပေးပါမယ် (`server/iam-uat-api-deploy-policy.json`)
2. SSM document `HRMS-DeployMobileApi` ကို ဆောက်ပါမယ်
3. Server ပေါ်မှာ `server/setup-mobile-api.sh` ကို run ပါမယ်: `/opt/hrms/mobile-api`၊ `/etc/hrms/hrms-mobile.env` (port နဲ့ token signing key ကို server ပေါ်မှာပဲ ထုတ်ပြီး ဘယ်မှာမှ မပြပါ)၊ systemd unit၊ `/var/lib/hrms/announcement-files`၊ `/var/lib/hrms/employee-photos` (owner `hrms`၊ mode 700)၊ `hrms.env` ထဲက `Announcement__FileFolder` နဲ့ `Employee__PhotoFolder`၊ `/usr/local/sbin/hrms-deploy-mobile-api`
4. `server/nginx-mobile-api.py` နဲ့ `/api/v1/` ကို mobile API ဆီ ပို့ပါမယ် (backup ယူပြီး `nginx -t` မအောင်ရင် ပြန်ထားပါမယ်)

**နောက်ပိုင်း:** `uat_deploy_ui` ကို push လုပ်ပြီး `mobile-api/` သို့မဟုတ် `api/src/` ပြောင်းရင် `.github/workflows/deploy-uat-mobile-api.yml` က build၊ test၊ deploy လုပ်ပါမယ်။ `/health/ready` က 200 မဖြစ်ရင် release အဟောင်းကို ပြန်ထည့်ပါမယ်။

**Swagger (UAT):** web API `https://<API_HOST_SSLIP>/swagger`၊ mobile API `https://<API_HOST_SSLIP>/api/v1/swagger` (`OpenApi__Enabled=true` ရှိမှ)။ Mobile ဘက်မှာ `POST /api/v1/auth/login` နဲ့ ရတဲ့ `accessToken` ကို **Authorize** ထဲ ထည့်ပါ။ Web ဘက် Swagger ကို sslip.io host မှာ ဖွင့်တာ `server/nginx-swagger.py` ပါ။

Mobile API က web API ရဲ့ `/etc/hrms/hrms.env` (connection string၊ `Grievance__PseudonymKey`၊ file folder တွေ၊ `AllowedHosts`) ကို မျှသုံးပါတယ်။ Signing key ကို ပြောင်းရင် app ထဲက login အားလုံး ပြန်ဝင်ရပါမယ်။

**Employee photo folder (server ရှိပြီးသားမှာ):** Employee profile photo upload (`POST /api/employees/{id}/photo`) က ပုံကို `Employee__PhotoFolder` ထဲမှာ သိမ်းပါတယ်။ ဒီ setting မရှိရင် release folder ထဲ ရောက်ပြီး deploy တိုင်း ပျောက်ပါမယ် (ဒါမှမဟုတ် upload က 500 error ဖြစ်ပါမယ်)။ ဒီ feature ပါတဲ့ API ကို `uat_deploy_ui` ကနေ deploy **မလုပ်ခင်** `5-setup-mobile-api.ps1` ကို တစ်ခါ ပြန် run ပါ (ထပ် run လို့ရပါတယ်၊ signing key ကို မပြောင်းပါ)။ Script က folder ကို ဖန်တီးပြီး `hrms.env` ထဲ ထည့်ကာ (backup ယူပါတယ်) run နေတဲ့ `hrms-api` နဲ့ `hrms-mobile-api` ကို restart လုပ်ပါတယ်။ စစ်ရန်: `sudo grep PhotoFolder /etc/hrms/hrms.env`။ `/var/lib/hrms/employee-photos` ကို database နဲ့အတူ backup လုပ်ပါ (ဝန်ထမ်း ဓာတ်ပုံတွေ၊ personal data)။ nginx က upload request (2 MB အထိ) ကို ခွင့်ပြုရပါမယ်: `client_max_body_size` က 2m ထက် မနည်းရပါ (nginx default က 1m ဖြစ်လို့ 413 ပြန်ပါမယ်)။

## Mobile app (APK) ဖြန့်ဝေခြင်း: Firebase App Distribution

> **Retired:** APK ကို အခု `uat_deploy` ကနေ VPS mobile API နဲ့ build လုပ်ပါတယ်။ လက်ရှိ setup ကို `deploy/vps/README.md` ရဲ့ "6. Mobile app (APK)" မှာ ကြည့်ပါ။ အောက်ကစာက AWS UAT အတွက် မှတ်တမ်းအဖြစ်ပဲ ကျန်ပါတယ်။

`uat_deploy_ui` ကို `hr_employee_app/` ပြောင်းထားတာ push လုပ်တိုင်း `.github/workflows/build-uat-apk.yml` က APK ကို build လုပ်ပါတယ် (UAT mobile API ကို ချိတ်ထားပါတယ်)။ Secret တွေ ထည့်ထားရင် release key နဲ့ sign လုပ်ပြီး Firebase App Distribution ရဲ့ `uat-testers` group ကို ပို့ပါတယ်။ Secret မရှိရင် အဲ့အဆင့်တွေကို ကျော်ပြီး APK ကို run ရဲ့ artifact အဖြစ်ပဲ ထားပါတယ်။ Build number က GitHub run number ဖြစ်လို့ build အသစ်က အဟောင်းပေါ် update တင်လို့ရပါတယ်။

**တစ်ကြိမ်ပဲ လုပ်ရမယ့် setup**

1. **Release key:** keystore (`hrms-release.jks`) ကို repo အပြင်မှာ သိမ်းထားပါ။ ပျောက်သွားရင် tester တွေ app ကို uninstall လုပ်ပြီးမှ ပြန်တင်ရပါမယ်။ GitHub secret တွေ:
   - `ANDROID_KEYSTORE_BASE64`: keystore ကို base64 ပြောင်းထားတဲ့ တစ်ကြောင်း
   - `ANDROID_KEYSTORE_PASSWORD`: keystore နဲ့ key password (တူတူပါ)
   - `ANDROID_KEY_ALIAS`: `hrms`
2. **Firebase project:** https://console.firebase.google.com → **Add project** (Google Analytics မလိုပါ)
3. Project ထဲမှာ **Add app → Android**၊ package name `com.apexcore.hr_employee_app` ထည့်ပါ (app ရဲ့ applicationId)။ `google-services.json` download မလိုပါ။ **Project settings → General** က **App ID** (`1:…:android:…`) ကို secret `FIREBASE_APP_ID` အဖြစ် ထည့်ပါ
4. **Release & Monitor → App Distribution → Get started**၊ ပြီးရင် **Testers & Groups** မှာ group `uat-testers` (alias အတိအကျ) ဆောက်ပြီး tester တွေရဲ့ email ထည့်ပါ
5. **Service account:** **Project settings → Service accounts → Manage service account permissions** (Google Cloud console) → **Create service account** → role **Firebase App Distribution Admin** → **Keys → Add key → JSON**။ Download လုပ်ထားတဲ့ JSON ဖိုင်ရဲ့ အကြောင်းအရာ အားလုံးကို secret `FIREBASE_SERVICE_ACCOUNT_JSON` အဖြစ် ထည့်ပါ။ ပြီးရင် ဖိုင်ကို ဖျက်ပါ
6. Secret တွေ ထည့်နည်း: GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**
7. **Actions → Build UAT APK → Run workflow** (branch `uat_deploy_ui`) နဲ့ စမ်းပါ

Tester တွေက Firebase က email ကို လက်ခံပြီး Firebase App Tester ကနေ (ဒါမှမဟုတ် email ထဲက link ကနေ) install လုပ်ရပါမယ်။ Build အသစ်ထွက်တိုင်း email ထပ်ရပါမယ်။ Android မှာ "Install unknown apps" ကို ခွင့်ပြုရပါမယ်။
