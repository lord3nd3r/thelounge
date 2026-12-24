import away from "./away";
import cap from "./cap";
import connection from "./connection";
import unhandled from "./unhandled";
import ctcp from "./ctcp";
import chghost from "./chghost";
import error from "./error";
import help from "./help";
import info from "./info";
import invite from "./invite";
import join from "./join";
import kick from "./kick";
import list from "./list";
import mode from "./mode";
import modelist from "./modelist";
import monitor from "./monitor";
import motd from "./motd";
import message from "./message";
import names from "./names";
import nick from "./nick";
import part from "./part";
import quit from "./quit";
import sasl from "./sasl";
import tagmsg from "./tagmsg";
import topic from "./topic";
import welcome from "./welcome";
import whois from "./whois";
import standardReply from "./standard-reply";

const events = [
	away,
	cap,
	connection,
	unhandled,
	ctcp,
	chghost,
	error,
	help,
	info,
	invite,
	join,
	kick,
	list,
	mode,
	modelist,
	monitor,
	motd,
	message,
	names,
	nick,
	part,
	quit,
	sasl,
	tagmsg,
	topic,
	welcome,
	whois,
	standardReply,
];

export default events;
