// PKGPATH: gno.land/r/astroperp/p2growthcaller
package p2growthcaller

import (
	"chain"
	"strconv"
	"strings"
	"testing"
	"time"

	"gno.land/p/astroperp/fp"
	"gno.land/r/astrooracle/oracle_v2"
	"gno.land/r/astroperp/ausdc"
	"gno.land/r/astroperp/engine"
	"gno.land/r/astroperp/lp_vault"
	"gno.land/r/astroperp/oracle_adapter"
)

const (
	s1Pub = "9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d"
	s2Pub = "aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb"
	s3Pub = "9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7"

	m1Pub        = "bfd9363ed4550bb83c2fb026401b687afcedad659ef8998025355fd351d35e48"
	makerAddrStr = "g12rha8mxlmdgzn2c38hxqxzypr5c7u4l2ne0nh8"

	obsBtcInit  = "5000000000000,1700000100,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,e7e51660461b855c84f2c6178e37b1e461260b7ebc1a3dc37e99f840e26a663e31181b4c21109957efda16cd6b45b19177a755e0a6ae82cb6ba935df85081905;5000000000000,1700000101,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,56e9f3b9b5f14e9505bd32681f3ec8fcf3c5c9e101f1a622171be6901661cb07881a55ac35114362d202d4a5e18e021b5010e942c32e1b22cfcd41817cc91805;5000000000000,1700000102,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,f7e361ea078a31bfcde248be9037f5d403fdcfd01e40268ee2bc7bf54ab6ef70117647133f260713a3a9ac60dc4576b145601890385c1c0ff702f3fe7ed13106"
	obsGnotInit = "4000000,1700000100,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,5f75505d9397e02b97c590853346bec3ce5d329ed14aae1a8c4c833ca60163008f4cc29ddec9a9e845ffd3678ba1ba8b74368358ca784e247fa1ad145cd51f0c;4000000,1700000101,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,74423fc3ce5ebfe335646cf2652ed5f984fd9567da41d761d9fe67c263b7643fd8f0b2e0c2f8c683bc5ae4ba807a9088845171fffdecc6383fc7ee350921080c;4000000,1700000102,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,8ac9c4e1adcf9fe71916e10286ebb683f517728c444c009dc4168720d75430210e9d26ae13b03154b115c907bb5d044395367c48ff18194663a22a7cc73cca0c"
	obsBtc110   = "5000000000000,1700000110,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,d46f54ce44bd9b97694d2f651b85f5d843dc10db0998e799bd106d1385bab9e0a0a886a2a8c2bbe4ae8464f8c062d569ae6c7d4607cfe41498ed69500c53920c;5000000000000,1700000111,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,b26803cfb1aa2d9848a5644969ccb15aa7002b6ecb2958d3f617bec6a155b2016f1d39613cfca58e7f4133b00e09c73ad6e479ecd8afac2c31f032617b4eaf08;5000000000000,1700000112,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,387acce97912cba6134daa50e399981953f28b15ab835abf384f7f87d5e096ca9ed09ba74b51851c6fbef8696eebc4be4bfcdb4950f3550fbe5f9e3a2dd52501"
	obsBtc116   = "5000000000000,1700000116,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,c8d17d388207d3b3aa624b04cacdb450586d05f4f8b2219cb0311c2787ea9df2882cd9311b5926d66c0cc30e9d18b0b95454cdc44d88ccb8f26df0e5240fcb03;5000000000000,1700000117,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,9a76cc626e38bfb7fa9680559a3d842a01c82c1f57c858f30dee86fc261e133585717630acabc3b2d752a7dab53555d29c3f924e8ace15e49a04c8a2e1342302;5000000000000,1700000118,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,1a876e21c78aaa222dfda25860883edab48347bc7e8fc9f271ed5a6f99e1013b71ee2818a6fcfddceba7051dbb2573ce70b7db06e520bba9a2806125e078a40b"
	obsBtc238   = "5000000000000,1700000238,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,88cce0ae673665fbc8010389cc6a73fb6a0b2e1d822070aec8cecc22094c7797da2e4a8169fd048a392e431cca14c138d3966ca34c77d8684cc2e576ec0f5007;5000000000000,1700000239,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,ce6b9c864f9b62877bd42d0f7418ccacf2698f45e789f5b42ecf4603ddf5b802d4f7c2dc9dbdac69f722b86ed5cdd8b53858a475be8cc45b47665f67cf8bcf08;5000000000000,1700000240,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,c08dbc3aab8be8a65e643dd425c0de279228e69b73936e64756e07a37d5bff679fba631197fc15c524f37c2c6d1821629d41247ca33bcf127d91de1302304d06"
	obsBtc248   = "5000000000000,1700000248,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,c31993ae34d165295921412d8264735eeb6a771b78e8b31556148d72ab5e95dbcf114710074200006a755ecc3ede65950d03fb1943bfab485160030466323608;5000000000000,1700000249,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,ee3e73c15c00fd8cf125f866ba3f7e2ee5bc94e43e82f165d107a1aa9568f25a775be06fab76a7d2aff8ab09d3b447777fc15ee53087e569a40148fb1025a30c;5000000000000,1700000250,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,42db21564a6d68ca861f49bbb236670ea93d4fa81d11d988d3abb22284be206b8a52ff13b4915ea4e26874485ba4833d0fafcfab28bdf0512d571f41f691d206"
	obsGnot248  = "4000000,1700000248,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,b1137bc60dd38d4241c4c73cd6d7b1d88db59d091b26454b879706279e468005fd15f9555f69ca3aa9d1cf0db5f2c6b4002d03b8d1b063b399244b79f0c10b0d;4000000,1700000249,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,e9c828278134467ab3d73a1b96ba6e84a7aa563932756079b2de5fe347bbdecc6c7b52dc175e6eadf645311b7841c03c68973b8cd8ef0f08ebb8790ec001ed0f;4000000,1700000250,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,5ea6ef87f6db4a9e552406644757cf884af87616f7d6205fc73bb482cd645a15a7d183752ce25a5b28fc49e0b1a3186f194d9020dc99cc31385ee5bc5db93c09"
	obsBtc280   = "5500000000000,1700000280,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,2fed853afed81ead887025c37107cae0b7a319e369b725ae76a584c348952a04b6bd870abd9e44f72259ffe02f7c7f7a19f77dfb3396fbd3f0407e2d3c4c9a02;5500000000000,1700000281,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,573983fef102f7ad30c75c0334433fe630137de81762345b60dc23d2568343913b548a85d25974d01c64feaa0a55b865cf3a835934b367c5c2fbc37fd820b603;5500000000000,1700000282,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,87336c55833e3bedeaa30e208c4dc9040129cbcc8681f475b483785a9369b7c716ae02f1245448e55e26be83127b0550b9d03cf9407f5106c8bdf40e6792720f"
	obsGnot280  = "4000000,1700000280,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,4e46ff0c3725b53b6553cb9837a9b88323ed219d73fe00ccd247126a1d1dddd97ed4f01e9b8643c7dffb16189c5bb718021402adbba9d7ba37c2a32e9918d603;4000000,1700000281,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,f23d94758b89cab4aa87f854d215092b69f145aa31ede08f7891bda6d5e5f5bccf10602e6631ee41bfd7422c2335ecacea6b3856bd975cf854ca92fabdaa2507;4000000,1700000282,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,ff91760b7b131cb972c3591ec96579c7b601c04d2c66dad0e0e457d1f6d95c4b35344344524595372e6f7f7fcaa22693ae8fbfb77dbdde948bb638a028abb400"
	obsBtc320   = "4950000000000,1700000320,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,6306073635fd92ae44c15f85c1bbf71868a90ed8049328eb5d1a2daf7087f7df2b0a19c3cd5a13f71bdbe01a2e7f1c2660764382eb013ea596c03a4ecc0d6304;4950000000000,1700000321,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,4dc23362aadf4fc3f050f15d2a684fd451ae40342654f73c1004aa0e0ddcc33c96f5fd583f40508b570441f96682c888cd06dce49a81261db74d74c97f801707;4950000000000,1700000322,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,74a2fd675919ec426291fee1dc5cfcf407163bd5005b9668d47a144c71ea01da1008a1c48d7ae1dba12da17483a0fa8afe5085b19b990745fef318b6e5fe720d"
	obsGnot320  = "4000000,1700000320,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,e65072ae61542fc414ba38995aa741b7adecb1d2aab55adbde174c17f630bbbcb789ada4e1df09157f33b0c6ded8b8ed6d32c5c60b19c3cc8f84381103203101;4000000,1700000321,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,a11c8730bf9821cf7cd7535c0bf167b3d30595b0bedefb26eb1e1cbc2aeedd2708ce3f412f15dc663def5734329f62326846c6590237a984ca75821ae711b709;4000000,1700000322,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,1873f5d2ac76073990ecea927a1e565d8fe076b6d341528ae5c77cc9d77920157d05200e6e766afa0c3be09cd65aeb14e63c4857063b1e3d96bc0bfc2919d908"
	obsBtc403   = "4950000000000,1700000403,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,4955b5bc18e689f6ea64fa3b64d9faba024f9a2401e90d6d10a9387baa711013ca94d1fbc3efdb5f2ef6a156e643a3a525efa20956035c216cff73bd12d4200a;4950000000000,1700000404,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,c2964793c658cbb9628a0bd4cba864ac16b4455e3f046768aa16ce95b3d132011812862bd1abc478fbd2b83837681a9d76e33faf2d1c1d998a871c770453b60a;4950000000000,1700000405,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,aa80ccd4f0010b7deb751cb383d6f0ec36bc978e01f0d32fd0210ec580e10885089ce252c6dadda573d6c9d5e612e3857db28c8038466a7c16fe889bdad10b02"
	obsBtc413   = "4950000000000,1700000413,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,388f244cbe05af971929050ab8958a4d449995dd87c2b32663e6553ccb47f205b001ce78a54c9eb54c0be1d0355050e497dbf8e33c4514690d329b060a571106;4950000000000,1700000414,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,928b2e194936c53cb68cb4de8e4c96acc1cc8d81e47717cd00daa19111418090582fb63869e0a1414bab01ee4e474f68075221b2d2302b90623b28d997ad2b01;4950000000000,1700000415,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,9eee975458136576f7fae9cb08fce964bd8a73ee34db51cb5a5a6336d36cdc38a4b95a637bbea7e0c41dcba5207708942498ec4c9f4114a80469a58c924bb702"
	obsBtc1403  = "4950000000000,1700001403,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,2ab7197e0716208b30bda3d462bfcd0f6b9a210d32d051ddd2f9fcd03620e15ce0379de32e0d28e9e717bd60f314d73521ec947c018e3bbd02dd2e59222ec00d;4950000000000,1700001404,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,931ac2c4b2e784291c0216c7b26ef9a79d0e5efd8f237af862df9a0f89c8760498cc8e293ec98751927b0ed6e44f9f061ab5357a1a3a0c19eef1c961c7b09d07;4950000000000,1700001405,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,3d37a52310812481e6373e8d992c3901001a1db6227a5f9f37465d9dc594320aff733543c901a07a8ee96939571036d6802a7d7447bc0e0e99803939cd54980e"

	rfqDigestOpen = "71931b3ac31bffe1ed968339461e6e5e7516cb4043df31738af0a4d975af9f4f"
	rfqSigOpen    = "9fb36724b3e0aa279fd326ac0cfee39d23f012d989951ca04be622354e2492cc406bb1922ee926665309e1b7c12aea9a884f6c9fc79e9733605540461ca1a90f"
	rfqSigBadDev  = "326fa7edff55958ca41d4e8bb1dfceecdad71f5bc8011cab4a123dd4354da1a1c75445cd959c2a9b856cd530b82b726935095252409fda9b4ba0d14438663b06"
	rfqSigNonce2  = "790ff0f46d2312cca8f3a281e1e61d87dfea877b3f2fbda42fec988e1205b94be638f998d21bcc8a09119d384efdf2aca8ed7afd5c65d69559c62a835095cb04"
	rfqSigNonce3      = "d100395f98979db9cb1983d44d7feaebddea618433d87eab7dadb58e5e1e6b0b6897fe29b73190ed8822eb2b84e08a32fec255692221f9e5c3fd97b5ab264102"
	rfqSigClose       = "7258bd50b323bb2981e60f248b84be7cf5dc316eea4ef4de97adb2d85c4723b9cb781fc96ea362d7738002e2c3f4a41d7173822686d75cd90d5dc3ab359ce909"
	obsBtc1410Liq     = "4710000000000,1700001410,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,75cfad36b01462cd00ff3f7c23f8037a55212451dc53612349002a78937c77be52ccb37c7ad00b12b54f5f248ada743184d1db9cc9d62ef3f1bef9ae87140306;4710000000000,1700001411,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,b4fe09a11849eae045e44a0da8295b131f0042e18fd7e8852e176fcebe4044ed4e7eac0a3504176d020b8ec707bd01be83872bccb6ad83849a912677d33f9a05;4710000000000,1700001412,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,02805b55f8906955d960277672fc32bb87b566a16b3dac4a6559d05a1d594177acd8bcb332d8c54b5951a658889e767e0e2b781bb9d94ac3d524c51afc2a8d06"
	obsBtc1415Rec     = "4950000000000,1700001415,9ad7a7410bfab46cbe4fdd5a63dc09b7c3b5a6efcd934906226fb66af0a3c74d,d752dd5047faaee0f7bfc816e77cead1629ab9e3ad6c8032f2702d0231805caccfa28560b3d6d338ca83fa1bddab14b16cbe44d356551277f9e7103561a1f607;4950000000000,1700001416,aa6e9dc05bdad7aa3bf62eed5c1bd60062465aa982360afae26356dbdf8f4ffb,6cdb39394399c3cc5b05e8615c9369a823f8fa6302dbcae556dbd8ae512c5cd5f317945bf2380dc912af92b3fd9ff118a3b222b3f9fcb5596ae8910d1bbc5d03;4950000000000,1700001417,9d5c345ddabdc63cf523dda55953b2615db114f661b566766fbd34ab5faf64c7,aa37518c98002c1fd99827bb73400c3243067dd721df69f40043cb3564f165ddc19c961639e176d1eb3072f0aaf4bd0a1eaa53a1b1f6758e0116438736e14907"
	rfqSigOpen20x     = "9c393656414e3cc1cb7007d914dee7e06f64a906c415a80d2998543cf39beae50dcc9d78eba722ce1fe94a63d263cf8e9e11e28141026a65e0842bf58affb206"
	rfqSigCloseOffLiq = "0e469a293e6c41f22a169c8a3921561b95a9e1cc20055202b8914310f2d5ec7f94903615867a9d34d996890395b785a0c82fd9867ca29dca48296b48bc1d6b06"
	rfqSigCloseClean8 = "ecb3186f138366818da4c3f0c1a00a05db1f76d38a1abb080f6c3aac13c44f0a8a3213607419541b91922a23da5d5344a35b0b03ac56ca74c454d4db546bd80b"
)

func setCtx(caller address, height, unixTs int64, send chain.Coins) {
	ctx := testing.GetContext()
	ctx.ChainID = "dev"
	ctx.Height = height
	ctx.Time = time.Unix(unixTs, 0)
	ctx.OriginCaller = caller
	ctx.CurrentRealm = testing.NewUserRealm(caller)
	ctx.OriginSend = send
	testing.SetContext(ctx)
}

func checkPanicVal(label, substr string, r any) {
	if r == nil {
		panic(label + ": expected panic containing " + substr + ", got none")
	}
	if substr != "" {
		msg := ""
		if err, ok := r.(error); ok {
			msg = err.Error()
		} else if s, ok := r.(string); ok {
			msg = s
		}
		if !strings.Contains(msg, substr) {
			panic(label + ": expected panic containing " + substr + ", got " + msg)
		}
	}
}

func assertPanicsContains(label, substr string, fn func()) {
	checkPanicVal(label, substr, revive(fn))
}

func assertInvariants(label string) {
	if err := lp_vault.CheckInvariants(); err != nil {
		panic(label + ": vault invariant failed: " + err.Error())
	}
}

func main(cur realm) {
	admin := engine.Admin()
	engineAddr := engine.SelfAddress()
	vaultAddr := lp_vault.SelfAddress()

	lpJr := chain.PackageAddress("gno.land/r/test/p2_lpjr")
	lpJr2 := chain.PackageAddress("gno.land/r/test/p2_lpjr2")
	lpSr2 := chain.PackageAddress("gno.land/r/test/p2_lpsr2")
	tA := chain.PackageAddress("gno.land/r/test/p2_ta")
	tB := chain.PackageAddress("gno.land/r/test/p2_tb")
	tC := chain.PackageAddress("gno.land/r/test/p2_tc")
	tU1 := chain.PackageAddress("gno.land/r/test/p2_tu1")
	tU2 := chain.PackageAddress("gno.land/r/test/p2_tu2")
	tQ := chain.PackageAddress("gno.land/r/test/p2_tq")
	keeper := chain.PackageAddress("gno.land/r/test/p2_keeper")
	maker := address(makerAddrStr)

	setCtx(oracle_v2.Admin(), 100, 1700000105, nil)
	oracle_v2.AddSigner(cross(cur), s1Pub, "s1")
	oracle_v2.AddSigner(cross(cur), s2Pub, "s2")
	oracle_v2.AddSigner(cross(cur), s3Pub, "s3")
	oracle_v2.SetThreshold(cross(cur), 3)
	oracle_v2.RegisterFeed(cross(cur), "BTC/USD", 8, 3600, 5000, 5000, 300, 600, 15, 30, 32)
	oracle_v2.RegisterFeed(cross(cur), "GNOT/USD", 8, 3600, 5000, 5000, 300, 600, 15, 30, 32)
	oracle_v2.UpdatePricePacked(cross(cur), "BTC/USD", obsBtcInit)
	oracle_v2.UpdatePricePacked(cross(cur), "GNOT/USD", obsGnotInit)

	setCtx(admin, 100, 1700000105, nil)
	oracle_adapter.ConfigureFeed(cross(cur), "BTC/USD", 3600, 0, false, 0, 0, 0)
	oracle_adapter.ConfigureFeed(cross(cur), "GNOT/USD", 3600, 0, false, 0, 0, 0)
	lp_vault.SetEngine(cross(cur), engineAddr)
	engine.SetVaultAddress(cross(cur), vaultAddr)

	engine.RegisterMarket(
		cross(cur), "BTC-USD", "BTC/USD",
		250_000, 150, 6, 50,
		1_000_000*fp.UsdScale, 10_000, 3_000,
		200_000*fp.UsdScale, 200_000*fp.UsdScale,
		10*fp.UsdScale, 1, 6, 45,
	)

	// Mint aUSDC cleanly while admin context is active.
	ausdc.AdminMint(cross(cur), lpJr, 120_000*int64(fp.TokenScale))
	ausdc.AdminMint(cross(cur), lpJr2, 50_000*int64(fp.TokenScale))
	ausdc.AdminMint(cross(cur), lpSr2, 20_000*int64(fp.TokenScale))
	ausdc.AdminMint(cross(cur), keeper, 50_000*int64(fp.TokenScale))
	ausdc.AdminMint(cross(cur), maker, 50_000*int64(fp.TokenScale))
	for _, tr := range []address{tA, tB, tC, tQ} {
		ausdc.AdminMint(cross(cur), tr, 50_000*int64(fp.TokenScale))
	}

	for _, tr := range []address{lpJr, lpJr2, lpSr2, keeper, maker, tA, tB, tC, tQ} {
		setCtx(tr, 100, 1700000105, nil)
		ausdc.Approve(cross(cur), vaultAddr, 200_000*int64(fp.TokenScale))
	}

	// Seed $100,000 Junior LP directly while lpCommitRequired is still false.
	setCtx(lpJr, 100, 1700000105, nil)
	engine.DepositLP(cross(cur), 100_000*fp.TokenScale, "")
	assertInvariants("after LP seed")

	// ============================================================
	// P2-1: CoW Anti-Wash Discount Guard
	// ============================================================
	setCtx(admin, 100, 1700000105, nil)
	engine.SetCowDiscountGuard(cross(cur), "BTC-USD", 3600, 25_000*fp.UsdScale, 30, 120, 120)

	// Batch 1 (t=108 -> 112): tA BUY $10k vs tB SELL $10k -> discount awarded.
	setCtx(tA, 101, 1700000108, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	b1A := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 2_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 52_000*fp.PriceScale)

	setCtx(tB, 101, 1700000108, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	b1B := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 2_000*fp.TokenScale, 10_000*fp.UsdScale, 0, 48_000*fp.PriceScale)

	setCtx(keeper, 102, 1700000112, nil)
	exec1, _ := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", strconv.FormatUint(b1A, 10)+","+strconv.FormatUint(b1B, 10), obsBtc110, "")
	if exec1 != 2 {
		panic("P2-1 batch 1 expected 2 executed")
	}
	_, st1, _ := engine.GetMarket("BTC-USD")
	if st1.TotalCowFeeSavedUSD == 0 || st1.TotalCowMatchedUSD != 10_000*fp.UsdScale {
		panic("P2-1 expected CoW fee discount on initial legitimate batch")
	}
	_, usedA, _, lastBuyA, okUsage := engine.GetCowTraderUsage(tA, "BTC-USD")
	if !okUsage || usedA != 10_000*fp.UsdScale || !lastBuyA {
		panic("P2-1 unexpected trader A CoW usage state")
	}

	// Batch 2 (t=118): repeat pair tA + tB ($5k) inside cooldown -> clears net skew, saves ZERO extra fee!
	setCtx(tA, 103, 1700000114, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	b2A := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 5_000*fp.UsdScale, 0, 52_000*fp.PriceScale)

	setCtx(tB, 103, 1700000114, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	b2B := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 5_000*fp.UsdScale, 0, 48_000*fp.PriceScale)

	setCtx(keeper, 104, 1700000118, nil)
	exec2, _ := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", strconv.FormatUint(b2A, 10)+","+strconv.FormatUint(b2B, 10), obsBtc116, "")
	if exec2 != 2 {
		panic("P2-1 batch 2 expected 2 executed")
	}
	_, st2, _ := engine.GetMarket("BTC-USD")
	if st2.TotalCowFeeSavedUSD != st1.TotalCowFeeSavedUSD {
		panic("P2-1 repeat pair within cooldown must receive 0 CoW fee discount")
	}

	// Batch 3 (t=240 > t=112+120s flip/pair cooldown): tA closes LONG $15k (SELL) vs fresh tC opens LONG $20k (BUY).
	// Rolling window cap for tA is $25k and used=$10k -> only $15k discount eligible!
	setCtx(tA, 105, 1700000236, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	b3A := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 15_000*fp.UsdScale, 0, 48_000*fp.PriceScale)

	setCtx(tC, 105, 1700000236, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	b3C := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 4_000*fp.TokenScale, 20_000*fp.UsdScale, 0, 52_000*fp.PriceScale)

	setCtx(keeper, 106, 1700000240, nil)
	exec3, _ := engine.ExecuteOrderBatch(cross(cur), "BTC/USD", strconv.FormatUint(b3A, 10)+","+strconv.FormatUint(b3C, 10), obsBtc238, "")
	if exec3 != 2 {
		panic("P2-1 batch 3 expected 2 executed")
	}
	_, usedA3, _, _, _ := engine.GetCowTraderUsage(tA, "BTC-USD")
	if usedA3 != 25_000*fp.UsdScale {
		panic("P2-1 expected trader A rolling CoW usage capped at $25k, got " + strconv.FormatUint(usedA3, 10))
	}

	// Clean up P2-1 open positions (tB $15k SHORT, tC $20k LONG).
	setCtx(tB, 107, 1700000236, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	c1B := engine.CreateOrder(cross(cur), "BTC-USD", "SHORT", "MARKET", true, "ausdc", 0, 15_000*fp.UsdScale, 0, 52_000*fp.PriceScale)

	setCtx(tC, 107, 1700000236, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	c1C := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 20_000*fp.UsdScale, 0, 48_000*fp.PriceScale)

	setCtx(keeper, 108, 1700000240, nil)
	if !engine.ExecuteOrder(cross(cur), c1B, obsBtc238, "") || !engine.ExecuteOrder(cross(cur), c1C, obsBtc238, "") {
		panic("P2-1 cleanup closes failed")
	}
	assertInvariants("after P2-1")

	// ============================================================
	// P2-2: ugnot OI Isolation, Reserve Payout & Treasury Cap
	// ============================================================
	setCtx(admin, 109, 1700000245, nil)
	lp_vault.SetUgnotRiskConfig(cross(cur), 2000, 10_000*fp.TokenScale, 2_000_000_000) // 20% global OI, $10k reserve target, 2,000 GNOT maxTreasury
	engine.SetMarketUgnotOICaps(cross(cur), "BTC-USD", 12_000*fp.UsdScale, 12_000*fp.UsdScale)

	setCtx(keeper, 109, 1700000245, nil)
	lp_vault.SeedUgnotReserve(cross(cur), 1_000*fp.TokenScale)

	// tU1 opens $8k LONG with 15,000 GNOT collateral ($600 spot / $510 effective).
	setCtx(tU1, 110, 1700000246, chain.Coins{{Denom: "ugnot", Amount: 15_000_000_000 + 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 15_000_000_000 + 1_200_000}})
	u1Open := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ugnot", 15_000_000_000, 8_000*fp.UsdScale, 0, 52_000*fp.PriceScale)

	// tU2 tries $5k LONG ($8k + $5k = $13k > $12k market ugnot cap -> auto-cancels).
	setCtx(tU2, 110, 1700000246, chain.Coins{{Denom: "ugnot", Amount: 10_000_000_000 + 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 10_000_000_000 + 1_200_000}})
	u2OverCap := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ugnot", 10_000_000_000, 5_000*fp.UsdScale, 0, 52_000*fp.PriceScale)

	setCtx(keeper, 111, 1700000250, nil)
	if !engine.ExecuteOrder(cross(cur), u1Open, obsBtc248, obsGnot248) {
		panic("P2-2 expected tU1 ugnot open to succeed")
	}
	if engine.ExecuteOrder(cross(cur), u2OverCap, obsBtc248, obsGnot248) {
		panic("P2-2 expected tU2 ugnot open exceeding MaxUgnotLongOIUSD to auto-cancel")
	}
	_, stU1, _ := engine.GetMarket("BTC-USD")
	if stU1.LongUgnotSizeUSD != 8_000*fp.UsdScale {
		panic("P2-2 expected LongUgnotSizeUSD == $8,000")
	}

	// Winning ugnot close at $55k pays from ugnotReserveAusdc first, shielding lpPoolAusdc!
	resBefore := lp_vault.UgnotReserveAusdc()
	lpBeforeWin := lp_vault.LPPoolAusdc()
	setCtx(tU1, 112, 1700000277, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	u1Close := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ugnot", 0, 8_000*fp.UsdScale, 0, 52_000*fp.PriceScale)
	setCtx(keeper, 113, 1700000282, nil)
	if !engine.ExecuteOrder(cross(cur), u1Close, obsBtc280, obsGnot280) {
		panic("P2-2 expected tU1 winning ugnot close")
	}
	resSpent := resBefore - lp_vault.UgnotReserveAusdc()
	lpDrop := uint64(0)
	if lpBeforeWin > lp_vault.LPPoolAusdc() {
		lpDrop = lpBeforeWin - lp_vault.LPPoolAusdc()
	}
	if resSpent < 700*fp.TokenScale || lpDrop > 10*fp.TokenScale {
		panic("P2-2 expected winning ugnot payout from ugnotReserveAusdc without draining lpPoolAusdc")
	}

	// tU2 opens $5k LONG @ $55k then closes losing @ $49.5k (-10% = ~$500 -> ~12,500 GNOT seized > 2,000 GNOT maxTreasury).
	setCtx(tU2, 114, 1700000278, chain.Coins{{Denom: "ugnot", Amount: 15_000_000_000 + 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 15_000_000_000 + 1_200_000}})
	u2Open := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ugnot", 15_000_000_000, 5_000*fp.UsdScale, 0, 57_000*fp.PriceScale)
	setCtx(keeper, 115, 1700000282, nil)
	if !engine.ExecuteOrder(cross(cur), u2Open, obsBtc280, obsGnot280) {
		panic("P2-2 expected tU2 ugnot open @ $55k")
	}

	setCtx(tU2, 116, 1700000317, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	u2CloseLoss := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ugnot", 0, 5_000*fp.UsdScale, 0, 47_000*fp.PriceScale)
	setCtx(keeper, 117, 1700000322, nil)
	if !engine.ExecuteOrder(cross(cur), u2CloseLoss, obsBtc320, obsGnot320) {
		panic("P2-2 expected tU2 losing ugnot close @ $49.5k")
	}
	if lp_vault.TreasuryUgnot() < 2_000_000_000 {
		panic("P2-2 expected seized treasury_ugnot to exceed 2,000 GNOT cap")
	}

	// New ugnot open must auto-cancel while TreasuryUgnot >= MaxTreasuryUgnot!
	setCtx(tU1, 118, 1700000318, chain.Coins{{Denom: "ugnot", Amount: 5_000_000_000 + 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 5_000_000_000 + 1_200_000}})
	u1Blocked := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ugnot", 5_000_000_000, 1_000*fp.UsdScale, 0, 52_000*fp.PriceScale)
	setCtx(keeper, 119, 1700000322, nil)
	if engine.ExecuteOrder(cross(cur), u1Blocked, obsBtc320, obsGnot320) {
		panic("P2-2 expected maxTreasuryUgnot guard to auto-cancel new ugnot open")
	}

	// BuyTreasuryUgnot routes proceeds to ugnotReserveAusdc toward target ($10k) first.
	resPreReb := lp_vault.UgnotReserveAusdc()
	setCtx(keeper, 120, 1700000322, nil)
	lp_vault.BuyTreasuryUgnot(cross(cur), 200*fp.TokenScale, 1, obsGnot320)
	if lp_vault.UgnotReserveAusdc() != resPreReb+200*fp.TokenScale {
		panic("P2-2 expected BuyTreasuryUgnot to refill ugnotReserveAusdc first toward target")
	}
	assertInvariants("after P2-2")

	// ============================================================
	// P2-3: Two-Phase Commit-Reveal LP Deposit/Withdraw Queue
	// ============================================================
	// Open one active aUSDC position (tQ $2k LONG) so active-market oracle verification runs during LP queue settlement.
	setCtx(tQ, 121, 1700000319, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	qOpen := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", false, "ausdc", 1_000*fp.TokenScale, 2_000*fp.UsdScale, 0, 52_000*fp.PriceScale)
	setCtx(keeper, 122, 1700000322, nil)
	if !engine.ExecuteOrder(cross(cur), qOpen, obsBtc320, "") {
		panic("P2-3 expected active test position tQ to open")
	}

	setCtx(admin, 199, 1700000399, nil)
	engine.SetLPQueueConfig(cross(cur), true, 1, 6, 45)

	setCtx(lpJr2, 199, 1700000399, nil)
	assertPanicsContains("direct DepositLP blocked", "2-phase commit queue", func() {
		engine.DepositLP(cross(cur), 1_000*fp.TokenScale, "")
	})
	assertPanicsContains("direct WithdrawLP blocked", "2-phase commit queue", func() {
		engine.WithdrawLP(cross(cur), 1_000*fp.TokenScale, 0, "")
	})

	// Queue Junior ($10k) and Senior ($5k) deposits at h=200, t=400.
	setCtx(lpJr2, 200, 1700000400, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	reqJr := engine.RequestLPDeposit(cross(cur), "JUNIOR", 10_000*fp.TokenScale, 1)

	setCtx(lpSr2, 200, 1700000400, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	reqSr := engine.RequestLPDeposit(cross(cur), "SENIOR", 5_000*fp.TokenScale, 1)

	if lp_vault.PendingLPDepositAusdc() != 15_000*fp.TokenScale || engine.PendingLPRequestCount() != 2 {
		panic("P2-3 unexpected pending LP deposit escrow")
	}

	checkPanicVal("premature cancel blocked", "settle window expires", revive(func() {
		engine.CancelExpiredLPRequest(cross(cur), reqJr)
	}))
	setCtx(keeper, 200, 1700000401, nil)
	checkPanicVal("same-height LP exec blocked", "min block delay", revive(func() {
		engine.ExecuteLPRequest(cross(cur), reqJr, "BTC/USD|"+obsBtc403)
	}))
	setCtx(keeper, 201, 1700000404, nil)
	checkPanicVal("pre-commit oracle tick rejected", "", revive(func() {
		engine.ExecuteLPRequest(cross(cur), reqJr, "BTC/USD|"+obsBtc320)
	}))

	if !engine.ExecuteLPRequest(cross(cur), reqJr, "BTC/USD|"+obsBtc403) ||
		!engine.ExecuteLPRequest(cross(cur), reqSr, "BTC/USD|"+obsBtc403) {
		panic("P2-3 expected queued JUNIOR and SENIOR deposits to execute cleanly")
	}
	if lp_vault.PendingLPDepositAusdc() != 0 || lp_vault.SeniorPoolAusdc() == 0 {
		panic("P2-3 expected LP deposit escrow drained and Senior pool funded")
	}
	assertInvariants("after P2-3 deposits")

	// Impossible minOut returns false and refunds escrowed aUSDC cleanly.
	lpJr2BeforeBad := ausdc.BalanceOf(lpJr2)
	setCtx(lpJr2, 202, 1700000410, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	reqBadMin := engine.RequestLPDeposit(cross(cur), "JUNIOR", 2_000*fp.TokenScale, 1_000_000*fp.TokenScale)

	setCtx(keeper, 203, 1700000415, nil)
	if engine.ExecuteLPRequest(cross(cur), reqBadMin, "BTC/USD|"+obsBtc413) {
		panic("P2-3 expected impossible minSharesOut LP deposit to fail safely")
	}
	if ausdc.BalanceOf(lpJr2) != lpJr2BeforeBad || lp_vault.PendingLPDepositAusdc() != 0 {
		panic("P2-3 expected failed LP deposit to refund full escrowed aUSDC")
	}

	// Expired deposit request cancels and refunds escrowed aUSDC.
	setCtx(lpJr2, 204, 1700000420, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	reqExp := engine.RequestLPDeposit(cross(cur), "JUNIOR", 1_000*fp.TokenScale, 1)
	setCtx(keeper, 205, 1700000470, nil) // > 420 + 45
	engine.CancelExpiredLPRequest(cross(cur), reqExp)
	if ausdc.BalanceOf(lpJr2) != lpJr2BeforeBad || lp_vault.PendingLPDepositAusdc() != 0 {
		panic("P2-3 expected expired LP deposit cancel to refund aUSDC")
	}

	// Queued withdraw after 900s cooldown escrows ALP and burns from vault on valid execution.
	setCtx(lpJr2, 210, 1700001400, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	reqWd := engine.RequestLPWithdraw(cross(cur), "JUNIOR", 2_000*fp.TokenScale, 1)
	if lp_vault.PendingLPSharesJunior() != 2_000*fp.TokenScale || lp_vault.BalanceOf(vaultAddr) != 2_000*int64(fp.TokenScale) {
		panic("P2-3 expected escrowed JUNIOR LP shares held by vault")
	}
	lpJr2BeforeWd := ausdc.BalanceOf(lpJr2)
	setCtx(keeper, 211, 1700001405, nil)
	if !engine.ExecuteLPRequest(cross(cur), reqWd, "BTC/USD|"+obsBtc1403) {
		panic("P2-3 expected queued LP withdraw to execute")
	}
	if ausdc.BalanceOf(lpJr2) <= lpJr2BeforeWd || lp_vault.PendingLPSharesJunior() != 0 || lp_vault.BalanceOf(vaultAddr) != 0 {
		panic("P2-3 expected LP withdraw payout and zero escrowed shares")
	}

	// Close tQ active position before P2-4
	setCtx(tQ, 212, 1700001402, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	testing.IssueCoins(engineAddr, chain.Coins{{Denom: "ugnot", Amount: 1_200_000}})
	qClose := engine.CreateOrder(cross(cur), "BTC-USD", "LONG", "MARKET", true, "ausdc", 0, 2_000*fp.UsdScale, 0, 47_000*fp.PriceScale)
	setCtx(keeper, 213, 1700001405, nil)
	if !engine.ExecuteOrder(cross(cur), qClose, obsBtc1403, "") {
		panic("P2-3 expected tQ position close")
	}
	assertInvariants("after P2-3")

	// ============================================================
	// P2-4: Signed Ed25519 RFQ Maker Quotes
	// ============================================================
	setCtx(admin, 214, 1700001405, nil)
	engine.SetRFQConfig(cross(cur), true, 2, 1, 100)

	setCtx(maker, 214, 1700001405, nil)
	engine.RegisterRFQMaker(cross(cur), m1Pub)

	if gotHex := engine.RFQQuoteDigestHex("dev", "gno.land/r/astroperp/engine", "BTC-USD", maker, true, false, 1000, 49_600*fp.PriceScale, 20_000*fp.UsdScale, 1_000*fp.UsdScale, 1, 1700002000, ""); gotHex != rfqDigestOpen {
		panic("P2-4 digest mismatch: " + gotHex)
	}

	// Reject self-trade, out-of-band deviation, and invalid signature.
	checkPanicVal("RFQ self-trade", "cannot be the same", revive(func() {
		engine.FillRFQQuote(cross(cur), "BTC-USD", maker, true, false, 1000, 49_600*fp.PriceScale, 20_000*fp.UsdScale, 1_000*fp.UsdScale, 1, 1700002000, "", rfqSigOpen, 10_000*fp.UsdScale, false, 1_000*fp.TokenScale, obsBtc1403)
	}))
	setCtx(tA, 214, 1700001405, nil)
	checkPanicVal("RFQ bad sig", "invalid RFQ quote", revive(func() {
		engine.FillRFQQuote(cross(cur), "BTC-USD", maker, true, false, 1000, 49_600*fp.PriceScale, 20_000*fp.UsdScale, 1_000*fp.UsdScale, 1, 1700002000, "", strings.Repeat("00", 64), 10_000*fp.UsdScale, false, 1_000*fp.TokenScale, obsBtc1403)
	}))
	checkPanicVal("RFQ out-of-collar", "exceeds oracle deviation", revive(func() {
		engine.FillRFQQuote(cross(cur), "BTC-USD", maker, true, false, 1000, 51_000*fp.PriceScale, 20_000*fp.UsdScale, 1_000*fp.UsdScale, 99, 1700002000, "", rfqSigBadDev, 10_000*fp.UsdScale, false, 1_000*fp.TokenScale, obsBtc1403)
	}))

	// Valid Open-Open fill: Maker BUY $10k LONG @ $49,600, Taker tA SELL $10k SHORT @ $49,600 -> 0 net skew delta!
	protBeforeRfq := lp_vault.ProtocolFeesAusdc()
	engine.FillRFQQuote(cross(cur), "BTC-USD", maker, true, false, 1000, 49_600*fp.PriceScale, 20_000*fp.UsdScale, 1_000*fp.UsdScale, 1, 1700002000, "", rfqSigOpen, 10_000*fp.UsdScale, false, 1_000*fp.TokenScale, obsBtc1403)

	pMaker, okM := engine.GetPosition(maker, "BTC-USD", "LONG")
	pTaker, okT := engine.GetPosition(tA, "BTC-USD", "SHORT")
	if !okM || !okT || pMaker.SizeUSD != 10_000*fp.UsdScale || pTaker.SizeUSD != 10_000*fp.UsdScale {
		panic("P2-4 expected both maker LONG and taker SHORT $10k positions opened")
	}
	_, stRfq1, _ := engine.GetMarket("BTC-USD")
	if stRfq1.LongSizeUSD != stRfq1.ShortSizeUSD || stRfq1.TotalRfqVolumeUSD != 10_000*fp.UsdScale || stRfq1.TotalRfqCount != 1 {
		panic("P2-4 expected zero net skew change and RFQ stats updated")
	}
	if lp_vault.ProtocolFeesAusdc() <= protBeforeRfq || !engine.IsRFQNonceUsed(maker, 1) {
		panic("P2-4 expected RFQ fees routed to protocol and nonce marked used")
	}

	// Nonce replay, CancelRFQQuote(2), and BumpRFQMinNonce(5) enforcement.
	checkPanicVal("RFQ replay", "already filled", revive(func() {
		engine.FillRFQQuote(cross(cur), "BTC-USD", maker, true, false, 1000, 49_600*fp.PriceScale, 20_000*fp.UsdScale, 1_000*fp.UsdScale, 1, 1700002000, "", rfqSigOpen, 5_000*fp.UsdScale, false, 1_000*fp.TokenScale, obsBtc1403)
	}))
	setCtx(maker, 215, 1700001405, nil)
	engine.CancelRFQQuote(cross(cur), 2)
	setCtx(tA, 215, 1700001405, nil)
	checkPanicVal("RFQ cancelled nonce", "already filled", revive(func() {
		engine.FillRFQQuote(cross(cur), "BTC-USD", maker, true, false, 1000, 49_600*fp.PriceScale, 20_000*fp.UsdScale, 1_000*fp.UsdScale, 2, 1700002000, "", rfqSigNonce2, 5_000*fp.UsdScale, false, 1_000*fp.TokenScale, obsBtc1403)
	}))
	setCtx(maker, 215, 1700001405, nil)
	engine.BumpRFQMinNonce(cross(cur), 5)

	setCtx(tA, 215, 1700001405, nil)
	checkPanicVal("RFQ below min nonce", "below min nonce", revive(func() {
		engine.FillRFQQuote(cross(cur), "BTC-USD", maker, true, false, 1000, 49_600*fp.PriceScale, 20_000*fp.UsdScale, 1_000*fp.UsdScale, 3, 1700002000, "", rfqSigNonce3, 5_000*fp.UsdScale, false, 1_000*fp.TokenScale, obsBtc1403)
	}))

	// Close-Close RFQ quote (nonce=5): closes both Maker LONG and Taker SHORT cleanly.
	engine.FillRFQQuote(cross(cur), "BTC-USD", maker, false, true, 0, 49_500*fp.PriceScale, 20_000*fp.UsdScale, 1_000*fp.UsdScale, 5, 1700002000, "", rfqSigClose, 10_000*fp.UsdScale, true, 0, obsBtc1403)

	_, okMAfter := engine.GetPosition(maker, "BTC-USD", "LONG")
	_, okTAfter := engine.GetPosition(tA, "BTC-USD", "SHORT")
	_, stRfq2, _ := engine.GetMarket("BTC-USD")
	if okMAfter || okTAfter || stRfq2.LongSizeUSD != 0 || stRfq2.ShortSizeUSD != 0 || stRfq2.TotalRfqVolumeUSD != 20_000*fp.UsdScale || stRfq2.TotalRfqCount != 2 {
		panic("P2-4 expected clean Close-Close RFQ settlement")
	}

	// Regression check (P2 High audit fix): liquidatable / bad-debt close leg via off-oracle RFQ must revert.
	engine.FillRFQQuote(cross(cur), "BTC-USD", maker, true, false, 500, 49_500*fp.PriceScale, 20_000*fp.UsdScale, 1_000*fp.UsdScale, 6, 1700002000, "", rfqSigOpen20x, 10_000*fp.UsdScale, false, 1_000*fp.TokenScale, obsBtc1403)
	setCtx(tA, 216, 1700001412, nil)
	checkPanicVal("RFQ close liquidatable/bad-debt guard", "max leverage", revive(func() {
		engine.FillRFQQuote(cross(cur), "BTC-USD", maker, false, true, 0, 46_700*fp.PriceScale, 20_000*fp.UsdScale, 1_000*fp.UsdScale, 7, 1700002000, "", rfqSigCloseOffLiq, 10_000*fp.UsdScale, true, 0, obsBtc1410Liq)
	}))
	setCtx(tA, 217, 1700001417, nil)
	engine.FillRFQQuote(cross(cur), "BTC-USD", maker, false, true, 0, 49_500*fp.PriceScale, 20_000*fp.UsdScale, 1_000*fp.UsdScale, 8, 1700002000, "", rfqSigCloseClean8, 10_000*fp.UsdScale, true, 0, obsBtc1415Rec)

	assertInvariants("final")
	println("ALL P2 COMMERCIAL GROWTH TESTS PASSED")
}

// Output:
// ALL P2 COMMERCIAL GROWTH TESTS PASSED
